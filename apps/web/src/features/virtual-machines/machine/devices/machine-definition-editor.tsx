'use client'

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  IconCpu,
  IconCode,
  IconChevronRight,
  IconExternalLink,
  IconArrowUp,
  IconArrowDown,
  IconDatabase,
  IconNetwork,
  IconSettings,
  IconPlus,
  IconSearch,
  IconDeviceDesktop,
  IconClock
} from '@tabler/icons-react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Notice } from '@/components/ui/notice'
import { NumberSliderField } from '@/components/ui/number-slider-field'
import { ResponsiveDialog, ResponsiveDialogContent, ResponsiveDialogTitle } from '@/components/ui/responsive-dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { Tooltip, TooltipTrigger, TooltipContent } from '@/components/ui/tooltip'
import { useFailureText } from '@/hooks/use-failure-text'
import { useSaveFeedback } from '@/hooks/use-save-feedback'
import { toast } from '@/hooks/use-toast'
import { getBff } from '@/lib/http/bff'
import { cn } from '@/lib/utils'
import {
  updateVirtualMachineDefinitionAction,
  previewVirtualMachineDefinitionAction
} from '@/server/orchestrator/virtual-machines/actions/machine-actions'
import { ActionResultError } from '@/shared/actions/action-result'
import { isVirtualMachineHostCurrent } from '@/shared/model/machines/machine-list-item'
import {
  SettingsSections,
  SettingsSection,
  SettingsField,
  SettingsItem,
  SettingsBlock
} from '@/shared/ui/settings/settings-layout'
import { UnsavedChangesBar } from '@/shared/ui/settings/unsaved-changes-bar'
import { UnsavedChangesGuard } from '@/shared/ui/unsaved-changes-dialog'
import { XmlEditor } from '@/shared/ui/xml-editor'
import { noHardwareLinks, type MachineHardwareLinks } from '../../admin/hardware-links'
import { virtualMachineRoute } from '../../console/use-console-info'
import {
  describeDomainDevice,
  domainFacts,
  deviceCategories,
  formatDeviceAddress,
  type DomainFacts
} from '../domain-facts'
import { child } from '../domain-xml'
import { AddDeviceDialog } from './add-device-dialog'
import { CpuGrid } from './cpu-grid'
import {
  addDevice,
  buildChange,
  countChanges,
  effectiveFields,
  effectiveResources,
  emptyDraft,
  isDeviceModified,
  removeDevice,
  resourceLimits,
  resourcesRowId,
  restoreDevice,
  revertDevice,
  setDeviceXml,
  setField,
  setResource,
  validateDraft,
  type DeviceFields,
  type DeviceKind,
  type Draft,
  type DraftErrors,
  type FieldValue,
  type Resources
} from './definition-draft'
import { DefinitionReviewDialog } from './definition-review-dialog'
import { categories, usesFields, type DeviceChoice } from './device-catalog'
import { DeviceDetail } from './device-detail'
import { deviceFieldErrors } from './device-fields'
import { definitionDeviceItem, type HardwareLabel } from './device-items'
import { type DeviceItem } from './device-list'
import { domainXmlOutline, domainXmlSectionAt } from './domain-xml-outline'
import { OptionSegments } from './option-segments'
import { machineDefinitionQueryKey, useMachineDefinition } from './use-machine-definition'
import { useMachineWorkspaceHeight } from './use-machine-workspace-height'
import { deviceOptionLabel, deviceTypeLabel } from './xml-device-field-options'
import { xmlWellFormed } from './xml-well-formed'
import type { HardwareRow } from './hardware-tables'
import type {
  VirtualMachineHostResources,
  HostReadStatus,
  VirtualMachineDefinition
} from '@/shared/contracts/virtual-machines'

const mergeErrors = (local: DraftErrors, server: DraftErrors): DraftErrors => {
  const merged: DraftErrors = { ...local }
  for (const [key, codes] of Object.entries(server)) {
    merged[key] = [...new Set([...(merged[key] ?? []), ...codes])]
  }
  return merged
}

/** The bus address the domain XML gives a disk (by target) or an interface (by MAC). */
const rowAddress = (kind: DeviceKind, name: string, facts: DomainFacts | null) => {
  if (!facts) return null
  if (kind === 'disk') return facts.addresses.disks[name] ?? null
  if (kind === 'interface') return facts.addresses.interfaces[name.toLowerCase()] ?? null
  return null
}

const hasErrorsFor = (errors: DraftErrors, id: string) => Object.keys(errors).some(key => key.startsWith(`${id}/`))

const DefinitionEditor = ({
  allowXml,
  hostId,
  uuid,
  definition: savedDefinition,
  initialDomainXml = false,
  hostCurrent,
  links,
  facts,
  onReload
}: {
  allowXml: boolean
  hostId: string
  uuid: string
  definition: VirtualMachineDefinition
  initialDomainXml?: boolean
  hostCurrent: boolean
  links: MachineHardwareLinks
  facts: DomainFacts | null
  onReload: () => Promise<unknown>
}) => {
  const t = useTranslations('virtualMachines.machine.devices')
  const tHardware = useTranslations('virtualMachines.admin.machine.hardware')
  const tPage = useTranslations('virtualMachines.admin.machine.hardwarePage')
  const failureText = useFailureText()
  const queryClient = useQueryClient()
  const [draft, setDraftState] = useState<Draft>(emptyDraft)
  const [domainBase, setDomainBase] = useState<{ xml: string; definition: VirtualMachineDefinition } | null>(null)
  const [domainView, setDomainView] = useState(false)
  const [domainText, setDomainText] = useState('')
  const [domainBaseline, setDomainBaseline] = useState('')
  const [xmlSelection, setXmlSelection] = useState<{ id: string | null; request: number; reveal: boolean } | null>(null)
  const navigationRef = useRef<HTMLElement>(null)
  const [previewing, setPreviewing] = useState(false)
  const definition = domainBase?.definition ?? savedDefinition
  const domainEdited = domainView && domainText !== domainBaseline
  const domainInvalid = domainEdited && !xmlWellFormed(domainText)
  const outline = useMemo(() => (domainView ? domainXmlOutline(domainText) : null), [domainView, domainText])
  const [lastOutline, setLastOutline] = useState<ReturnType<typeof domainXmlOutline>>(null)
  if (outline && outline !== lastOutline) setLastOutline(outline)
  const pendingChange = () =>
    domainEdited
      ? { expectedRevision: savedDefinition.revision, devices: [], domainXml: domainText }
      : { ...buildChange(definition, draft), ...(domainBase ? { domainXml: domainBase.xml } : {}) }

  const [serverErrors, setServerErrors] = useState<DraftErrors>({})
  const [conflict, setConflict] = useState(false)
  const [selectedId, setSelectedId] = useState(resourcesRowId)
  const [browse, setBrowse] = useState(false)
  const [review, setReview] = useState(false)
  const [section, setSection] = useState<'cpu' | 'ram' | 'boot'>('cpu')
  const e = useTranslations('virtualMachines.machine.devices.editor')
  const workspaceRef = useMachineWorkspaceHeight()

  const { data: capacity } = useQuery({
    queryKey: ['virtual-machines', 'host-resources', hostId],
    enabled: allowXml && hostCurrent,
    retry: false,
    queryFn: ({ signal }) =>
      getBff<VirtualMachineHostResources>(
        `/api/bff/virtual-machines/hosts/${encodeURIComponent(hostId)}/resources`,
        signal
      )
  })

  const { data: deviceCapabilities } = useQuery({
    queryKey: ['virtual-machines', 'device-options', hostId, uuid, definition.revision],
    enabled: hostCurrent,
    staleTime: 300000,
    retry: false,
    queryFn: ({ signal }) =>
      getBff<{ options: Record<string, string[]> }>(
        `${virtualMachineRoute(hostId, uuid)}/definition/device-options`,
        signal
      )
  })
  const supportedOptions = deviceCapabilities?.options

  const initialPreview = useQuery({
    queryKey: ['virtual-machines', 'domain-xml-preview', hostId, uuid, savedDefinition.revision],
    enabled: allowXml && initialDomainXml && hostCurrent,
    retry: false,
    queryFn: () =>
      previewVirtualMachineDefinitionAction(hostId, uuid, { expectedRevision: savedDefinition.revision, devices: [] })
  })
  const [initialPreviewLoaded, setInitialPreviewLoaded] = useState(false)
  if (!initialPreviewLoaded && initialPreview.data?.ok) {
    setInitialPreviewLoaded(true)
    setDomainText(initialPreview.data.data.xml)
    setDomainBaseline(initialPreview.data.data.xml)
    setDomainView(true)
  }

  const [filter, setFilter] = useState('')
  const [addOpen, setAddOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [reloading, setReloading] = useState(false)
  const saveFeedback = useSaveFeedback(draft)

  const update = (change: (current: Draft) => Draft) => {
    setDraftState(change)
    setServerErrors({})
  }
  const localErrors = validateDraft(definition, draft, { xmlWellFormed })
  const errors = mergeErrors(localErrors, serverErrors)
  const localInvalid = domainEdited ? domainInvalid : Object.keys(localErrors).length > 0
  const changeCount = domainEdited ? 1 : countChanges(draft) + (domainBase ? 1 : 0)
  const disabled = saving || previewing || !hostCurrent

  type Row = {
    id: string
    kind: DeviceKind | 'resources'
    item: Omit<DeviceItem, 'group'> & { group?: string; address?: string | null }
    removed: boolean
  }
  const label: HardwareLabel = key => tHardware(key as never)
  const named = (kind: DeviceKind, fields: DeviceFields, id: string, original?: string) => {
    if (usesFields(kind) && draft.xml[id] !== undefined) return { name: t(`kinds.${kind}`), kind: 'XML', detail: id }
    if (usesFields(kind)) return definitionDeviceItem(kind, fields, links, label, t('list.newDevice'))
    const fragment = draft.xml[id] ?? original
    const details =
      fragment && xmlWellFormed(fragment)
        ? domainFacts(`<domain><devices>${fragment}</devices></domain>`)?.devices[0]
        : undefined
    return {
      name: t(`kinds.${kind}` as never),
      kind: details?.type ?? kind,
      detail: details?.detail ?? details?.name ?? id,
      address: details?.address
    }
  }
  const rows: Row[] = [
    {
      id: resourcesRowId,
      kind: 'resources',
      removed: false,
      item: {
        id: resourcesRowId,
        group: 'resources',
        name: t('list.resources'),
        kind: null,
        detail: (({ vcpus, memoryMiB }: Resources) => `${vcpus} {'vCPU ·'} ${memoryMiB} {'MiB'}`)(
          effectiveResources(definition.resources, draft)
        ),
        modified: Object.keys(draft.resources).length > 0,
        invalid: Object.keys(errors).some(key => key.startsWith('/') && key !== '/')
      }
    },
    ...definition.devices.map(device => {
      const removed = draft.removed.includes(device.id)
      return {
        id: device.id,
        kind: device.kind,
        removed,
        item: {
          id: device.id,
          ...named(device.kind, effectiveFields(device, draft), device.id, device.xml),
          removed,
          modified: isDeviceModified(draft, device.id),
          invalid: hasErrorsFor(errors, device.id)
        }
      }
    }),
    ...draft.added.map(added => ({
      id: added.id,
      kind: added.kind,
      removed: false,
      item: {
        id: added.id,
        ...named(added.kind, added.fields, added.id, added.template),
        added: true,
        invalid: hasErrorsFor(errors, added.id)
      }
    }))
  ]

  const hardwareRows: HardwareRow[] = [
    ...rows
      .filter((row): row is Row & { kind: DeviceKind } => row.kind !== 'resources')
      .map(row => ({
        id: row.id,
        category: categories[row.kind],
        name: row.item.name,
        mono: row.item.mono,
        type: deviceTypeLabel(row.item.kind),
        address: row.item.address ?? rowAddress(row.kind, row.item.name, facts),
        detail: row.item.detail,
        href: row.item.href,
        removed: row.item.removed,
        modified: row.item.modified,
        added: row.item.added,
        invalid: row.item.invalid,
        editable: true
      })),
    ...(allowXml ? [] : (facts?.devices ?? [])).map(device => ({
      id: device.id,
      category: device.category,
      name: device.name,
      mono: device.category === 'serial' || device.category === 'controllers',
      type: deviceTypeLabel(device.type),
      address: device.address,
      detail: device.detail
    }))
  ]
  const xmlRows: HardwareRow[] =
    (outline ?? lastOutline)?.devices.map(({ id, kind, index, element }) => {
      const known = describeDomainDevice(element, index)
      let name = t(`kinds.${kind}` as never)
      let type: string | null = known?.type ?? element.attributes.model ?? element.attributes.type ?? null
      let detail = known?.detail ?? known?.name ?? null
      if (kind === 'disk') {
        name = child(element, 'target')?.attributes.dev ?? name
        const device = element.attributes.device ?? 'disk'
        type = device === 'disk' || device === 'cdrom' ? label(`device.${device}`) : device
        const source = child(element, 'source')?.attributes
        detail = source?.file ?? source?.volume ?? null
      } else if (kind === 'interface') {
        name = child(element, 'mac')?.attributes.address ?? name
        type = child(element, 'model')?.attributes.type ?? null
        const source = child(element, 'source')?.attributes
        detail = source?.network ?? source?.bridge ?? null
      } else if (kind === 'graphics') {
        name = element.attributes.type?.toUpperCase() ?? name
        const listen = child(element, 'listen')?.attributes.type
        type = listen ?? (element.attributes.listen ? 'address' : null)
      }
      return {
        id,
        category: categories[kind],
        name,
        mono: kind === 'disk' || kind === 'interface',
        type: deviceTypeLabel(type),
        detail,
        address: formatDeviceAddress(child(element, 'address')?.attributes),
        editable: Boolean(outline)
      }
    }) ?? []
  const displayedRows = domainView ? xmlRows : hardwareRows
  const selectedXmlRanges = xmlSelection?.id && outline?.ranges.get(xmlSelection.id)
  const selectXml = (id: string) => {
    setXmlSelection(previous => ({ id, request: (previous?.request ?? 0) + 1, reveal: true }))
    setBrowse(false)
  }
  const selectAtCursor = (offset: number) => {
    if (!outline) return
    const id = domainXmlSectionAt(outline, offset)
    setXmlSelection(previous =>
      previous?.id === id && !previous.reveal ? previous : { id, request: previous?.request ?? 0, reveal: false }
    )
  }
  useEffect(() => {
    if (!domainView || !xmlSelection?.id || xmlSelection.reveal) return
    const sidebar = navigationRef.current
    const item = sidebar?.querySelector('[aria-current="true"]')
    if (!sidebar || !item) return
    const bounds = sidebar.getBoundingClientRect()
    const row = item.getBoundingClientRect()
    if (row.top < bounds.top) sidebar.scrollTop += row.top - bounds.top
    else if (row.bottom > bounds.bottom) sidebar.scrollTop += row.bottom - bounds.bottom
  }, [domainView, xmlSelection])
  const needle = filter.trim().toLowerCase()
  const visibleRows =
    needle === ''
      ? displayedRows
      : displayedRows.filter(row =>
          [row.name, row.type, row.address, row.detail].some(value => value?.toLowerCase().includes(needle))
        )
  const current = rows.find(row => row.id === selectedId) ?? rows[0]
  const savedDevice = definition.devices.find(device => device.id === current?.id)
  const addedDevice = draft.added.find(added => added.id === current?.id)
  const device = savedDevice ?? addedDevice

  const select = (id: string) => {
    setSelectedId(id)
    setBrowse(false)
  }

  const discardAll = () => {
    update(emptyDraft)
    setDomainBase(null)
    setDomainView(false)
    setDomainText('')
    setDomainBaseline('')
  }
  const switchDomain = async (next: 'hardware' | 'domain') => {
    if ((next === 'domain') === domainView) return true
    if (previewing) return false
    if (next === 'hardware' && !domainEdited) {
      setDomainView(false)
      return true
    }
    setPreviewing(true)
    try {
      const result = await previewVirtualMachineDefinitionAction(hostId, uuid, pendingChange())
      if (!result.ok) {
        if (result.error.code === 'conflict') setConflict(true)
        failureText.toast(t('failed.title'), new ActionResultError(result.error))
        return false
      }
      if (next === 'domain') {
        setDomainText(result.data.xml)
        setDomainBaseline(result.data.xml)
        setXmlSelection(null)
        setLastOutline(null)
        setDomainView(true)
      } else {
        setDomainBase(result.data)
        setDraftState(emptyDraft())
        setDomainView(false)
        setSelectedId(resourcesRowId)
      }
      return true
    } catch (error) {
      failureText.toast(t('failed.title'), error)
      return false
    } finally {
      setPreviewing(false)
    }
  }

  const pickDevice = async (kind: DeviceChoice) => {
    setAddOpen(false)
    const baseDraft = domainEdited ? emptyDraft() : draft
    if (domainView && !(await switchDomain('hardware'))) return
    const added = addDevice(baseDraft, kind)
    update(() => {
      const newDisk = added.draft.added.find(item => item.id === added.id)
      return allowXml && newDisk?.kind === 'disk' ? setField(added.draft, newDisk, 'sourceType', 'volume') : added.draft
    })
    setFilter('')
    select(added.id)
  }

  const apply = async () => {
    saveFeedback.resetSaveFeedback()
    setSaving(true)
    setServerErrors({})
    setConflict(false)
    try {
      const result = await updateVirtualMachineDefinitionAction(hostId, uuid, pendingChange())
      if (result.ok) {
        const { appliesAt, ...next } = result.data
        queryClient.setQueryData(machineDefinitionQueryKey(hostId, uuid), next)
        void queryClient.invalidateQueries({ queryKey: ['virtual-machines'], exact: false, refetchType: 'inactive' })
        const fresh = emptyDraft()
        setDraftState(fresh)
        setDomainBase(null)
        setDomainView(false)
        setDomainText('')
        setDomainBaseline('')
        setSelectedId(resourcesRowId)
        saveFeedback.confirmSaved(fresh)
        if (appliesAt === 'next-start') {
          toast({
            title: t('appliedNextStart.title'),
            description: t('appliedNextStart.description'),
            variant: 'success'
          })
        }
        return
      }
      const { error } = result
      if (error.code === 'validation') {
        const fieldErrors = error.fieldErrors ?? {}
        setServerErrors(fieldErrors)
        const first = Object.keys(fieldErrors)[0]
        const target = first === undefined ? undefined : rows.find(row => first.startsWith(`${row.id}/`))
        if (target) select(target.id)
      } else if (error.code === 'conflict') {
        setConflict(true)
      }
      if (error.code !== 'conflict') {
        failureText.toast(t('failed.title'), new ActionResultError(error))
      }
    } catch (error) {
      failureText.toast(t('failed.title'), error)
    } finally {
      setSaving(false)
    }
  }

  const reload = async () => {
    setReloading(true)
    try {
      await onReload()
      setConflict(false)
    } finally {
      setReloading(false)
    }
  }

  const wholeChangeCodes = errors['/']
  const detailErrors = current ? deviceFieldErrors(errors, current.kind === 'resources' ? '' : current.id) : {}

  const values = effectiveResources(definition.resources, draft)
  const key = section === 'cpu' ? 'vcpus' : 'memoryMiB'
  const setNumber = (n: number) => update(now => setResource(now, definition.resources, key, n))
  const memoryMax = Math.min(
    resourceLimits.memoryMiB.max,
    Math.max(
      definition.resources.memoryMiB ?? 16,
      capacity?.memory.totalKib ? Math.floor(capacity.memory.totalKib / 1024) : resourceLimits.memoryMiB.max
    )
  )
  const advanced = allowXml && !!definition.tuning
  const settings = { ...definition.tuning, ...draft.tuning }
  const memoryInvalid = !!draft.resources?.memoryMiB && Number(values.memoryMiB) > memoryMax
  const invalid =
    memoryInvalid ||
    (advanced &&
      !!(draft.resources?.vcpus || draft.tuning?.threads || draft.tuning?.sockets) &&
      !Number.isInteger(Number(values.vcpus) / Number(settings.sockets) / Number(settings.threads)))
  const tune = (k: string, v: string) =>
    update(now => {
      const tuning = { ...now.tuning, [k]: v }
      if (definition.tuning?.[k] === v) delete tuning[k]
      return { ...now, tuning }
    })
  const bootIds = (settings.bootOrder ?? '').split(',').filter(Boolean)
  const bootCandidates = rows.filter(
    row =>
      !row.removed &&
      (row.kind === 'disk' || row.kind === 'interface' || row.kind === 'hostdev' || bootIds.includes(row.id))
  )
  const bootOrder = bootIds.filter(id => bootCandidates.some(row => row.id === id))
  const moveBoot = (id: string, delta: number) => {
    const ordered = [...bootOrder]
    const index = ordered.indexOf(id)
    const target = index + delta
    if (index < 0 || target < 0 || target >= ordered.length) return
    ordered.splice(index, 1)
    ordered.splice(target, 0, id)
    tune('bootOrder', ordered.join(','))
  }
  const choice = (k: 'model' | 'sockets' | 'threads' | 'boot', options: string[]) => {
    const supported = k === 'model' ? supportedOptions?.['cpu.mode'] : undefined
    const available = supported ? options.filter(option => supported.includes(option)) : options
    return (
      <SettingsItem
        title={e(k === 'boot' ? 'bootOrder' : k)}
        description={k === 'model' ? e('modelHint') : undefined}
      >
        {available.length > 0 && (k === 'sockets' || k === 'threads' || available.includes(settings[k] ?? '')) ? (
          <OptionSegments
            label={e(k === 'boot' ? 'bootOrder' : k)}
            value={settings[k] ?? ''}
            options={available.map(value => ({ value, label: deviceOptionLabel(value) }))}
            allowCustom={k === 'sockets' || k === 'threads'}
            disabled={disabled}
            onChange={value => tune(k, value)}
          />
        ) : (
          <Select
            disabled={disabled || (k === 'model' && settings[k] === 'custom')}
            value={settings[k]}
            onValueChange={v => tune(k, v)}
          >
            <SelectTrigger
              className='w-44'
              aria-label={e(k === 'boot' ? 'bootOrder' : k)}
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {[...new Set([...available, settings[k] ?? 'default'])].map(v => (
                <SelectItem
                  key={v}
                  disabled={!available.includes(v)}
                  value={v}
                >
                  {deviceOptionLabel(v)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </SettingsItem>
    )
  }
  const flag = (k: 'pages' | 'menu', yes: string, no: string) => (
    <SettingsField
      label={e(k)}
      description={e(k === 'menu' ? 'menuHint' : 'pagesHint')}
    >
      <Switch
        disabled={disabled}
        checked={settings[k] === yes}
        onCheckedChange={v => tune(k, v ? yes : no)}
      />
    </SettingsField>
  )
  const textField = (k: 'cpuset' | 'shares') => (
    <SettingsField
      label={e(k)}
      description={k === 'cpuset' ? e('affinity') : e('sharesHint')}
    >
      <Input
        className='w-36'
        disabled={disabled}
        placeholder={k === 'cpuset' ? '0-3,6' : '1024'}
        value={settings[k] ?? ''}
        onChange={ev => tune(k, ev.target.value)}
      />
    </SettingsField>
  )
  const add = (
    <Button
      className='min-w-0 justify-center gap-1 has-[>svg]:px-2 @min-[1024px]:gap-2 @min-[1024px]:has-[>svg]:px-3'
      disabled={disabled || domainInvalid}
      variant='primary'
      onClick={() => {
        setBrowse(false)
        setAddOpen(true)
      }}
    >
      <IconPlus className='size-4' />
      <span className='truncate'>{tPage('add')}</span>
    </Button>
  )
  const navigation = (
    <div className='grid gap-5 text-sm'>
      <div className='grid gap-2'>
        <Input
          type='search'
          placeholder={tPage('filter')}
          aria-label={tPage('filter')}
          value={filter}
          onChange={ev => setFilter(ev.target.value)}
        />
        <div className={cn('grid gap-2', allowXml && 'grid-cols-[minmax(0,1fr)_auto]')}>
          {add}
          {allowXml ? (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant='secondary'
                  disabled={disabled || domainInvalid}
                  onClick={() => {
                    setBrowse(false)
                    void switchDomain(domainView ? 'hardware' : 'domain')
                  }}
                  aria-label={e(domainView ? 'hardwareMode' : 'domainXml')}
                >
                  {domainView ? (
                    <IconSettings className='hidden size-4 @min-[1024px]:block' />
                  ) : (
                    <IconCode className='size-4' />
                  )}
                  {e(domainView ? 'hardwareMode' : 'xmlShort')}
                </Button>
              </TooltipTrigger>
              <TooltipContent>{e(domainView ? 'hardwareMode' : 'domainXml')}</TooltipContent>
            </Tooltip>
          ) : null}
        </div>
      </div>
      <div className='grid gap-1'>
        <h3 className='px-2 text-xs font-medium text-foreground-muted'>{tPage('processor')}</h3>
        {(['cpu', 'ram', 'boot'] as const)
          .filter(k => (domainView || advanced || k !== 'boot') && (e(k) + ' ' + k).toLowerCase().includes(needle))
          .map(k => (
            <Button
              key={k}
              className={cn(
                'justify-start gap-2 rounded-control bg-surface-editor hover:bg-control-hover',
                (domainView ? xmlSelection?.id === `resource:${k}` : current?.kind === 'resources' && section === k) &&
                  'bg-primary/15 text-primary hover:bg-primary/20'
              )}
              aria-current={
                domainView ? xmlSelection?.id === `resource:${k}` : current?.kind === 'resources' && section === k
              }
              variant='ghost'
              disabled={domainView && !outline?.ranges.get(`resource:${k}`)?.length}
              onClick={() => {
                if (domainView) selectXml(`resource:${k}`)
                else {
                  setSection(k)
                  select(resourcesRowId)
                }
              }}
            >
              <IconCpu className='size-4' />
              {e(k)}
              <IconChevronRight className='ms-auto size-4 text-foreground-muted' />
            </Button>
          ))}
      </div>
      {deviceCategories.map(category => {
        const list = visibleRows.filter(r => r.category === category)
        if (!list.length) return null
        const Icon =
          (
            { storage: IconDatabase, network: IconNetwork, display: IconDeviceDesktop } as Record<
              string,
              typeof IconCpu
            >
          )[category] ?? IconSettings
        return (
          <div
            key={category}
            className='grid min-w-0 gap-1'
          >
            <h3 className='px-2 text-xs font-medium text-foreground-muted'>{tPage(`categories.${category}`)}</h3>
            {list.map(r => (
              <div
                key={r.id}
                className='flex min-w-0 items-center'
              >
                <button
                  type='button'
                  disabled={!r.editable}
                  aria-label={r.name}
                  aria-current={domainView ? xmlSelection?.id === r.id : current?.id === r.id}
                  title={[r.type, r.address, r.detail].filter(Boolean).join(' · ')}
                  onClick={() => (domainView ? selectXml(r.id) : select(r.id))}
                  className={cn(
                    'flex min-h-10 min-w-0 flex-1 items-center gap-2 rounded-control bg-surface-editor px-3 py-2 text-left hover:bg-control-hover cursor-pointer focus-visible:outline-ring focus-visible:outline-2 disabled:cursor-default',
                    (domainView ? xmlSelection?.id === r.id : current?.id === r.id) &&
                      'bg-primary/15 text-primary font-medium hover:bg-primary/20',
                    r.removed && 'line-through'
                  )}
                >
                  <Icon className='size-4 shrink-0' />
                  <span className='min-w-0 flex-1 truncate'>{r.name}</span>
                  <small className='max-w-20 truncate text-foreground-muted'>{r.type}</small>
                  {r.invalid ? '!' : (r.added || r.modified || r.removed) && '•'}
                  <IconChevronRight className='size-3.5 shrink-0 text-foreground-muted' />
                </button>
                {r.href ? (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Link
                        className='ms-1 inline-flex size-9 shrink-0 items-center justify-center rounded-control bg-surface-editor text-foreground-muted hover:bg-control-hover hover:text-foreground'
                        href={r.href}
                        aria-label={e('openRelated') + ' ' + (r.detail ?? r.name)}
                      >
                        <IconExternalLink className='size-4' />
                      </Link>
                    </TooltipTrigger>
                    <TooltipContent side='right'>
                      {e(r.category === 'storage' ? 'openStorage' : 'openNetwork')}
                    </TooltipContent>
                  </Tooltip>
                ) : null}
              </div>
            ))}
          </div>
        )
      })}
    </div>
  )
  return (
    <>
      {conflict ? (
        <Notice
          tone='warning'
          title={t('conflict.title')}
          description={t('conflict.description')}
          retry={{ onRetry: () => void reload(), pending: reloading, label: t('conflict.reload') }}
        />
      ) : null}
      {wholeChangeCodes ? (
        <Notice
          tone='danger'
          title={t('failed.title')}
          description={wholeChangeCodes.map(code => t(`errors.${code}` as never)).join(' ')}
        />
      ) : null}
      <div
        ref={workspaceRef}
        data-machine-device-workspace
        className='@container w-full min-w-0'
      >
        <div className='@min-[640px]:lg:flex @min-[640px]:lg:min-h-0 @min-[640px]:lg:h-[var(--device-editor-height,calc(100dvh-16rem))] @min-[640px]:lg:flex-col'>
          <div className='grid items-start gap-8 @min-[640px]:lg:min-h-0 @min-[640px]:lg:flex-1 @min-[640px]:lg:grid-rows-[minmax(0,1fr)] @min-[640px]:lg:items-stretch @min-[640px]:grid-cols-[14.5rem_minmax(0,1fr)] @min-[1024px]:grid-cols-[17.5rem_minmax(0,1fr)] @min-[1024px]:gap-12'>
            <aside
              ref={navigationRef}
              className='scrollbar-thin hidden @min-[640px]:block min-w-0 pe-4 [scrollbar-gutter:stable] @min-[640px]:lg:min-h-0 @min-[640px]:lg:overflow-x-hidden @min-[640px]:lg:overflow-y-auto @min-[640px]:lg:overscroll-contain'
            >
              {navigation}
            </aside>
            {domainView ? (
              <div
                data-machine-device-detail
                className='flex min-h-0 min-w-0 flex-1 flex-col gap-3'
              >
                <div className='flex shrink-0 items-center justify-between gap-3'>
                  <div className='grid gap-1'>
                    <h2 className='text-xl font-medium'>{e('domainXml')}</h2>
                    <p className='text-xs text-foreground-muted'>{e('domainXmlHint')}</p>
                  </div>
                  <Button
                    variant='secondary'
                    className='@min-[640px]:hidden'
                    onClick={() => setBrowse(true)}
                  >
                    <IconSearch className='size-4' />
                    {e('browse')}
                  </Button>
                </div>
                <XmlEditor
                  value={domainText}
                  highlight={
                    xmlSelection && selectedXmlRanges
                      ? { ranges: selectedXmlRanges, request: xmlSelection.reveal ? xmlSelection.request : undefined }
                      : undefined
                  }
                  label={e('domainXml')}
                  onChange={disabled ? undefined : setDomainText}
                  onCursorOffsetChange={selectAtCursor}
                  className='@min-[640px]:lg:h-auto @min-[640px]:lg:min-h-0 @min-[640px]:lg:flex-1'
                />
                {domainInvalid ? (
                  <p
                    role='alert'
                    className='text-danger text-sm'
                  >
                    {t('errors.xml_invalid')}
                  </p>
                ) : null}
              </div>
            ) : (
              <div
                data-machine-device-detail
                className='flex min-w-0 flex-col gap-5 @min-[640px]:lg:scrollbar-thin @min-[640px]:lg:min-h-0 @min-[640px]:lg:overflow-y-auto @min-[640px]:lg:overscroll-contain @min-[640px]:lg:pe-3 @min-[640px]:lg:[scrollbar-gutter:stable]'
              >
                <div className='flex justify-between gap-2 @min-[640px]:hidden'>
                  <Button
                    variant='secondary'
                    onClick={() => setBrowse(true)}
                  >
                    <IconSearch className='size-4' />
                    {e('browse')}
                  </Button>
                  {add}
                </div>
                {definition.running ? (
                  <div className='flex items-center gap-2 text-xs text-foreground-muted'>
                    <IconClock className='size-4 shrink-0' />
                    {t('note')}
                  </div>
                ) : null}
                {device && current && current.kind !== 'resources' ? (
                  <>
                    <DeviceDetail
                      hostId={hostId}
                      uuid={uuid}
                      key={current.id}
                      allowXml={allowXml}
                      supportedOptions={supportedOptions}
                      device={device}
                      kind={current.kind}
                      title={t(`kinds.${current.kind}`)}
                      draft={draft}
                      fields={effectiveFields(device, draft)}
                      errors={detailErrors}
                      removed={current.removed}
                      disabled={disabled}
                      onField={(fieldKey: string, value: FieldValue) =>
                        update(draftNow => setField(draftNow, device, fieldKey, value))
                      }
                      onPreviewXml={async () => {
                        setPreviewing(true)
                        try {
                          const result = await previewVirtualMachineDefinitionAction(hostId, uuid, pendingChange())
                          if (!result.ok) {
                            if (result.error.code === 'conflict') setConflict(true)
                            failureText.toast(t('failed.title'), new ActionResultError(result.error))
                            return null
                          }
                          return result.data.definition.devices.find(item => item.id === device.id)?.xml ?? null
                        } catch (error) {
                          failureText.toast(t('failed.title'), error)
                          return null
                        } finally {
                          setPreviewing(false)
                        }
                      }}
                      onXml={xml => {
                        update(draftNow => setDeviceXml(draftNow, device, xml))
                      }}
                      onRevert={() => update(draftNow => revertDevice(draftNow, device.id))}
                      onRemove={() => {
                        update(draftNow => removeDevice(draftNow, device.id))
                        setBrowse(false)
                        if (addedDevice) setSelectedId(resourcesRowId)
                      }}
                      onRestore={() => update(draftNow => restoreDevice(draftNow, device.id))}
                    />
                  </>
                ) : (
                  <>
                    <h2 className='text-xl font-medium'>{e(section)}</h2>
                    {section === 'ram' ? (
                      <SettingsSections>
                        <SettingsSection title={e('allocation')}>
                          <SettingsField
                            label={t('resources.memoryMiB')}
                            description={e('memoryRange', { max: String(memoryMax) })}
                            wide
                          >
                            <NumberSliderField
                              rangeLabel={t('resources.memoryMiB')}
                              value={Number.isFinite(values.memoryMiB) ? String(values.memoryMiB) : ''}
                              onValueChange={value => setNumber(value === '' ? NaN : Number(value))}
                              min={16}
                              max={memoryMax}
                              suffix={t('resources.unit')}
                              allowEmpty
                              disabled={disabled}
                            />
                          </SettingsField>
                        </SettingsSection>
                        {advanced ? (
                          <SettingsSection title={e('memory')}>{flag('pages', 'huge', 'standard')}</SettingsSection>
                        ) : null}
                      </SettingsSections>
                    ) : null}
                    {section === 'cpu' ? (
                      <SettingsSections>
                        <SettingsSection title={e('allocation')}>
                          <SettingsBlock>
                            <CpuGrid
                              title={e('grid')}
                              hint={e('gridHint')}
                              label={t('resources.vcpus')}
                              value={values.vcpus}
                              capacity={capacity?.cpuCount}
                              disabled={disabled}
                              onChange={setNumber}
                            />
                          </SettingsBlock>
                          <SettingsField
                            label={t('resources.vcpus')}
                            description={t('resources.vcpusHint')}
                          >
                            <Input
                              className='w-28'
                              type='number'
                              disabled={disabled}
                              {...resourceLimits.vcpus}
                              value={Number.isNaN(values.vcpus) ? '' : (values.vcpus ?? '')}
                              onChange={ev => setNumber(ev.target.valueAsNumber)}
                            />
                          </SettingsField>
                          {advanced ? choice('model', ['host-model', 'host-passthrough']) : null}
                        </SettingsSection>
                        {advanced ? (
                          <>
                            <SettingsSection
                              title={e('topology')}
                              description={e('topologyHint')}
                            >
                              {choice('sockets', ['1', '2', '4', '8'])}
                              {choice('threads', ['1', '2', '4'])}
                            </SettingsSection>
                            <SettingsSection title={e('advanced')}>
                              {textField('cpuset')}
                              {textField('shares')}
                            </SettingsSection>
                          </>
                        ) : null}
                      </SettingsSections>
                    ) : null}
                    {section === 'boot' ? (
                      <SettingsSection title={e('startup')}>
                        {settings.bootOrder !== undefined ? (
                          <SettingsBlock className='grid gap-3'>
                            <div className='grid gap-1'>
                              <h3 className='text-sm font-medium'>{e('bootOrder')}</h3>
                              <p className='text-xs text-foreground-muted'>{e('bootOrderHint')}</p>
                            </div>
                            {[
                              ...bootOrder,
                              ...bootCandidates.map(row => row.id).filter(id => !bootOrder.includes(id))
                            ].map(id => {
                              const row = bootCandidates.find(item => item.id === id)!
                              const index = bootOrder.indexOf(id)
                              return (
                                <div
                                  key={id}
                                  className='flex items-center gap-3 rounded-control bg-surface-band px-3 py-2'
                                >
                                  <Switch
                                    aria-label={row.item.name}
                                    checked={index >= 0}
                                    disabled={disabled || (index >= 0 && bootOrder.length === 1)}
                                    onCheckedChange={checked =>
                                      tune(
                                        'bootOrder',
                                        (checked ? [...bootOrder, id] : bootOrder.filter(item => item !== id)).join(',')
                                      )
                                    }
                                  />
                                  <span className='min-w-0 flex-1 truncate text-sm'>
                                    {index >= 0 ? index + 1 + ' · ' : ''}
                                    {row.item.name}
                                  </span>
                                  <Button
                                    size='sm'
                                    variant='ghost'
                                    aria-label={e('moveUp')}
                                    disabled={disabled || index <= 0}
                                    onClick={() => moveBoot(id, -1)}
                                  >
                                    <IconArrowUp className='size-4' />
                                  </Button>
                                  <Button
                                    size='sm'
                                    variant='ghost'
                                    aria-label={e('moveDown')}
                                    disabled={disabled || index < 0 || index >= bootOrder.length - 1}
                                    onClick={() => moveBoot(id, 1)}
                                  >
                                    <IconArrowDown className='size-4' />
                                  </Button>
                                </div>
                              )
                            })}
                          </SettingsBlock>
                        ) : null}
                        {settings.bootOrder === undefined && settings.boot === 'per-device' ? (
                          <SettingsItem
                            title={e('bootOrder')}
                            description={e('manual')}
                          />
                        ) : null}
                        {settings.bootOrder === undefined && settings.boot !== 'per-device'
                          ? choice('boot', ['hd', 'cdrom', 'network', 'fd'])
                          : null}
                        {flag('menu', 'yes', 'no')}
                      </SettingsSection>
                    ) : null}
                    {invalid || Object.keys(deviceFieldErrors(errors, '')).length ? (
                      <p
                        role='alert'
                        className='text-danger'
                      >
                        {e('invalid')}
                      </p>
                    ) : null}
                  </>
                )}
              </div>
            )}
          </div>
          <UnsavedChangesBar
            floating
            changeCount={changeCount}
            saving={saving}
            saved={saveFeedback.saved}
            disabled={!hostCurrent}
            saveLabel={e('review')}
            saveDisabled={localInvalid || (!domainEdited && invalid)}
            note={definition.running ? t('note') : undefined}
            onSave={() => setReview(true)}
            onDiscard={discardAll}
          />
        </div>
      </div>
      <ResponsiveDialog
        open={browse}
        onOpenChange={setBrowse}
      >
        <ResponsiveDialogContent drawerClassName='max-h-[88dvh]'>
          <div className='grid gap-5 overflow-y-auto max-lg:px-5 max-lg:pb-5'>
            <ResponsiveDialogTitle>{e('browse')}</ResponsiveDialogTitle>
            {navigation}
          </div>
        </ResponsiveDialogContent>
      </ResponsiveDialog>
      <DefinitionReviewDialog
        open={review}
        hostId={hostId}
        uuid={uuid}
        allowXml={allowXml}
        definition={definition}
        draft={draft}
        change={pendingChange()}
        names={Object.fromEntries(
          rows.map(row => [
            row.id,
            row.kind !== 'resources' && !usesFields(row.kind) ? (row.item.detail ?? row.item.name) : row.item.name
          ])
        )}
        domainEdited={domainEdited}
        localDomainBefore={domainBaseline}
        localDomainAfter={domainText}
        disabled={disabled || (!domainEdited && invalid) || localInvalid}
        onClose={() => setReview(false)}
        onSave={() => {
          setReview(false)
          void apply()
        }}
      />
      <AddDeviceDialog
        allowXml={allowXml}
        open={addOpen}
        onOpenChange={setAddOpen}
        onPick={kind => void pickDevice(kind)}
      />
      <UnsavedChangesGuard
        dirty={changeCount > 0}
        onDiscard={discardAll}
      />
    </>
  )
}

/**
 * Edits a machine's CPU, memory and devices: a list of devices, the selected one in a detail pane (settings or XML),
 * and one draft applied as a single change. Offered to administrators only; the caller checks that.
 */
export const MachineDefinitionEditor = ({
  allowXml,
  initialDomainXml = false,
  hostId,
  uuid,
  host,
  links = noHardwareLinks,
  facts = null
}: {
  allowXml: boolean
  initialDomainXml?: boolean
  hostId: string
  uuid: string
  host: HostReadStatus
  /** The platform and read-only devices from the domain XML; null when it could not be read. */
  facts?: DomainFacts | null
  /** Where disks and networks open; absent without a match. */
  links?: MachineHardwareLinks
}) => {
  const t = useTranslations('virtualMachines.machine.devices')
  const failureText = useFailureText()
  const query = useMachineDefinition(hostId, uuid, true)
  const definition = query.data

  let body: ReactNode
  if (definition?.persistent === false) {
    body = (
      <Notice
        tone='info'
        title={t('transient.title')}
        description={t('transient.description')}
      />
    )
  } else if (definition) {
    body = (
      <DefinitionEditor
        key={definition.revision}
        allowXml={allowXml}
        initialDomainXml={initialDomainXml}
        hostId={hostId}
        uuid={uuid}
        definition={definition}
        hostCurrent={isVirtualMachineHostCurrent(host)}
        links={links}
        facts={facts}
        onReload={() => query.refetch()}
      />
    )
  } else if (query.isError) {
    body = (
      <Notice
        tone='danger'
        title={t('loadFailed')}
        description={failureText.message(query.error)}
        retry={{ onRetry: () => void query.refetch(), pending: query.isFetching }}
      />
    )
  } else {
    body = (
      <div
        aria-hidden='true'
        className='grid gap-4'
      >
        <Skeleton className='h-32' />
        <Skeleton className='h-48' />
      </div>
    )
  }

  return body
}
