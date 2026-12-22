'use client'

import { useEffect, useRef, useMemo, useState, type ReactNode } from 'react'
import { IconCode, IconClockHour4, IconPlus, IconSearch, IconSettings } from '@tabler/icons-react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { Notice } from '@/components/ui/notice'
import { ResponsiveDialog, ResponsiveDialogContent, ResponsiveDialogTitle } from '@/components/ui/responsive-dialog'
import { Skeleton } from '@/components/ui/skeleton'
import { Tooltip, TooltipTrigger, TooltipContent } from '@/components/ui/tooltip'
import { useFailureText } from '@/hooks/use-failure-text'
import { useSaveFeedback } from '@/hooks/use-save-feedback'
import { toast } from '@/hooks/use-toast'
import { getBff } from '@/lib/http/bff'
import {
  discardVirtualMachinePendingChangesAction,
  updateVirtualMachineDefinitionAction
} from '@/server/orchestrator/virtual-machines/actions/machine-actions'
import { ActionResultError } from '@/shared/actions/action-result'
import { isVirtualMachineHostCurrent } from '@/shared/model/machines/machine-list-item'
import { UnsavedChangesBar } from '@/shared/ui/settings/unsaved-changes-bar'
import { UnsavedChangesGuard } from '@/shared/ui/unsaved-changes-dialog'
import { XmlEditor } from '@/shared/ui/xml-editor'
import { noHardwareLinks, type MachineHardwareLinks } from '../../admin/hardware-links'
import { DiskStoragePanel } from '../storage/disk-storage-panel'
import { problemPlaces } from '../tuning/tuning-model'
import { tuningReview } from '../tuning/tuning-review'
import { InterfaceBandwidth } from '../tuning/tuning-sections'
import { useTuningDraft, type TuningEditor } from '../tuning/use-tuning-draft'
import { machineInsightsQueryKey, useMachineCompatibility, usePendingChanges } from '../use-machine-insights'
import { AddDeviceDialog } from './add-device-dialog'
import {
  addDevice,
  buildChange,
  countChanges,
  effectiveFields,
  emptyDraft,
  isChangeTooLarge,
  removeDevice,
  resourcesRowId,
  restoreDevice,
  revertDevice,
  setDeviceXml,
  setField,
  validateDraft,
  type Draft,
  type DraftErrors,
  type FieldValue
} from './definition-draft'
import { DefinitionReviewDialog } from './definition-review-dialog'
import { DeviceDetail } from './device-detail'
import { deviceFieldErrors } from './device-fields'
import { domainXmlOutline, domainXmlSectionAt } from './domain-xml-outline'
import { HardwareNavigation, type HardwarePanel, type PanelEntry } from './hardware-navigation'
import {
  domainXmlRows,
  editorDevices,
  filterRows,
  interfaceMac,
  readOnlyRows,
  type HardwareRow,
  type HardwareRowLabels
} from './hardware-rows'
import { HostSupportPanel } from './host-support-panel'
import { insightMarkers, pendingCount, type ResourceSection } from './insight-markers'
import { PendingChangesNotice } from './pending-changes-notice'
import { previewDefinition } from './preview-definition'
import { ResourcePanel, resourceState } from './resource-panels'
import { machineDefinitionQueryKey, useMachineDefinition } from './use-machine-definition'
import { useMachineWorkspaceHeight } from './use-machine-workspace-height'
import { xmlWellFormed } from './xml-well-formed'
import type { DeviceChoice } from './device-catalog'
import type { DomainFacts } from '../domain-facts'
import type {
  VirtualMachineHostResources,
  HostReadStatus,
  VirtualMachineDefinition,
  VirtualMachineDefinitionUpdate,
  VirtualMachinePendingChange
} from '@/shared/contracts/virtual-machines'

const mergeErrors = (local: DraftErrors, server: DraftErrors): DraftErrors => {
  const merged: DraftErrors = { ...local }
  for (const [key, codes] of Object.entries(server)) {
    merged[key] = [...new Set([...(merged[key] ?? []), ...codes])]
  }
  return merged
}

const resourceSections: readonly ResourceSection[] = ['cpu', 'ram', 'boot']
const areaSections: Partial<Record<string, ResourceSection>> = { processor: 'cpu', memory: 'ram', boot: 'boot' }

/** What a saved disk or interface has beyond its definition: the disk's storage, the interface's rate limits. */
const DeviceTuning = ({
  machine,
  device,
  running,
  tuning,
  disabled
}: {
  machine: { hostId: string; uuid: string }
  device: VirtualMachineDefinition['devices'][number]
  running: boolean
  tuning: TuningEditor
  disabled: boolean
}) => {
  const target = typeof device.fields.target === 'string' ? device.fields.target : null
  const mac = typeof device.fields.mac === 'string' ? device.fields.mac : null
  if (device.kind === 'disk' && target && device.fields.device !== 'cdrom') {
    return (
      <DiskStoragePanel
        machine={machine}
        target={target}
        running={running}
      />
    )
  }
  if (device.kind === 'interface' && mac) {
    return (
      <InterfaceBandwidth
        editor={tuning}
        mac={mac}
        disabled={disabled}
      />
    )
  }
  return null
}

const DefinitionEditor = ({
  allowXml,
  hostId,
  uuid,
  definition: savedDefinition,
  initialDomainXml = false,
  hostCurrent,
  links,
  facts,
  tuning,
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
  /** The tuning draft, kept above this editor so it survives the remount after a definition save. */
  tuning: TuningEditor | null
  onReload: () => Promise<unknown>
}) => {
  const t = useTranslations('virtualMachines.machine.devices')
  const tHardware = useTranslations('virtualMachines.admin.machine.hardware')
  const e = useTranslations('virtualMachines.machine.devices.editor')
  const tHost = useTranslations('virtualMachines.machine.devices.host')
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
  const outline = useMemo(() => (domainView ? domainXmlOutline(domainText) : null), [domainView, domainText])
  const [lastOutline, setLastOutline] = useState<ReturnType<typeof domainXmlOutline>>(null)
  if (outline && outline !== lastOutline) setLastOutline(outline)
  const pendingChange = () =>
    domainEdited
      ? { expectedRevision: savedDefinition.revision, devices: [], domainXml: domainText }
      : { ...buildChange(definition, draft), ...(domainBase ? { domainXml: domainBase.xml } : {}) }
  let domainProblem: 'xml_too_large' | 'xml_invalid' | null = null
  if (domainEdited && isChangeTooLarge(pendingChange())) domainProblem = 'xml_too_large'
  else if (domainEdited && !xmlWellFormed(domainText)) domainProblem = 'xml_invalid'
  const domainInvalid = domainProblem !== null

  const [serverErrors, setServerErrors] = useState<DraftErrors>({})
  const [conflict, setConflict] = useState(false)
  const [selectedId, setSelectedId] = useState(resourcesRowId)
  const [browse, setBrowse] = useState(false)
  const [review, setReview] = useState(false)
  const [panel, setPanel] = useState<HardwarePanel>('cpu')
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

  const compatibility = useMachineCompatibility(hostId, uuid, savedDefinition.revision, hostCurrent)
  const pending = usePendingChanges(hostId, uuid, hostCurrent && savedDefinition.running)
  const markers = insightMarkers(pending.data, compatibility.data)
  const supportedOptions = compatibility.data?.options

  const initialPreview = useQuery({
    queryKey: ['virtual-machines', 'domain-xml-preview', hostId, uuid, savedDefinition.revision],
    enabled: allowXml && initialDomainXml && hostCurrent,
    retry: false,
    queryFn: () => previewDefinition(hostId, uuid, { expectedRevision: savedDefinition.revision, devices: [] })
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
  const definitionChanges = domainEdited ? 1 : countChanges(draft) + (domainBase ? 1 : 0)
  const changeCount = definitionChanges + (tuning?.count ?? 0)
  const tuningInvalid = tuning?.invalid ?? false
  const invalidTuning = problemPlaces(tuning?.problems ?? {})
  const disabled = saving || previewing || !hostCurrent
  const tTuning = useTranslations('virtualMachines.machine.tuning')
  const tuningItems =
    review && tuning?.saved && tuning.draft && tuning.count > 0
      ? tuningReview(
          tuning.saved,
          tuning.draft,
          (key, values) => tTuning(key as never, values as never),
          tTuning(tuning.live ? 'appliesNow' : 'appliesNextStart')
        )
      : []

  const labels: HardwareRowLabels = {
    kind: kind => t(`kinds.${kind}` as never),
    newDevice: t('list.newDevice'),
    hardware: key => tHardware(key as never)
  }
  const devices = editorDevices(definition, draft, errors, {
    links,
    facts,
    labels,
    invalidMacs: invalidTuning.macs
  })
  const hardwareRows: HardwareRow[] = [...devices.map(device => device.row), ...(allowXml ? [] : readOnlyRows(facts))]
  const shownOutline = outline ?? lastOutline
  const xmlRows = shownOutline ? domainXmlRows(shownOutline, Boolean(outline), labels) : []
  const visibleRows = filterRows(domainView ? xmlRows : hardwareRows, filter)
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
  const current = selectedId === resourcesRowId ? null : (devices.find(item => item.id === selectedId) ?? null)
  const savedDevice = definition.devices.find(item => item.id === current?.id)
  const addedDevice = draft.added.find(added => added.id === current?.id)
  const device = savedDevice ?? addedDevice

  const select = (id: string) => {
    setSelectedId(id)
    setBrowse(false)
  }
  const openPanel = (next: HardwarePanel) => {
    setPanel(next)
    select(resourcesRowId)
  }

  const discardAll = () => {
    tuning?.reset()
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
      const result = await previewDefinition(hostId, uuid, pendingChange())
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
      return newDisk?.kind === 'disk' ? setField(added.draft, newDisk, 'sourceType', 'volume') : added.draft
    })
    setFilter('')
    select(added.id)
  }

  /** Applies tuning alone, which needs no review: each change shows where it is made. */
  const applyTuning = async () => {
    if (!tuning) return
    saveFeedback.resetSaveFeedback()
    setSaving(true)
    try {
      if (await tuning.apply()) toast({ title: e('tuningApplied'), variant: 'success' })
    } finally {
      setSaving(false)
    }
  }

  /** Keeps the saved definition from a write's result, and says when the write takes effect. */
  const storeDefinition = ({ appliesAt, ...next }: VirtualMachineDefinitionUpdate) => {
    queryClient.setQueryData(machineDefinitionQueryKey(hostId, uuid), next)
    return appliesAt
  }

  const apply = async () => {
    saveFeedback.resetSaveFeedback()
    setSaving(true)
    setServerErrors({})
    setConflict(false)
    try {
      const result = await updateVirtualMachineDefinitionAction(hostId, uuid, pendingChange())
      if (result.ok) {
        const appliesAt = storeDefinition(result.data)
        void queryClient.invalidateQueries({ queryKey: machineInsightsQueryKey(hostId, uuid) })
        void queryClient.invalidateQueries({ queryKey: ['virtual-machines'], exact: false, refetchType: 'inactive' })
        const fresh = emptyDraft()
        setDraftState(fresh)
        setDomainBase(null)
        setDomainView(false)
        setDomainText('')
        setDomainBaseline('')
        setSelectedId(resourcesRowId)
        saveFeedback.confirmSaved(fresh)
        // The definition's new revision remounts this editor; tuning kept above it is applied after.
        if (tuning && tuning.count > 0) await tuning.apply()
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
        const target = first === undefined ? undefined : devices.find(item => first.startsWith(`${item.id}/`))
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

  const [discarding, setDiscarding] = useState(false)
  /** Stores the hardware the machine runs with again, so nothing waits for its next start. */
  const discardPending = async () => {
    setDiscarding(true)
    try {
      const result = await discardVirtualMachinePendingChangesAction(hostId, uuid, savedDefinition.revision)
      if (!result.ok) {
        if (result.error.code === 'conflict') setConflict(true)
        failureText.toast(t('pending.discardFailed'), new ActionResultError(result.error))
        return false
      }
      tuning?.reset()
      storeDefinition(result.data)
      void queryClient.invalidateQueries({ queryKey: machineInsightsQueryKey(hostId, uuid) })
      void tuning?.refresh()
      toast({ title: t('pending.discarded'), variant: 'success' })
      return true
    } catch (error) {
      failureText.toast(t('pending.discardFailed'), error)
      return false
    } finally {
      setDiscarding(false)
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
  const detailErrors = deviceFieldErrors(errors, current?.id ?? '')
  const resources = resourceState(definition, draft, capacity, allowXml)
  const { invalid } = resources

  const openMac = !domainView && savedDevice && !current?.removed ? interfaceMac(savedDevice) : null
  const isPanelOpen = (section: ResourceSection) => !domainView && !current && panel === section
  /** Where the tuning that blocks the review is. What is on screen is left out: its field says what is wrong. */
  const invalidElsewhere = [
    ...(['cpu', 'ram'] as const).filter(section => invalidTuning[section] && !isPanelOpen(section)).map(key => e(key)),
    ...[...invalidTuning.macs].filter(mac => mac !== openMac)
  ]
  const invalidElsewhereNotice = invalidElsewhere.length ? (
    <Notice
      tone='danger'
      title={e('invalidElsewhere', { places: invalidElsewhere.join(', ') })}
    />
  ) : null

  const needle = filter.trim().toLowerCase()
  const unsupportedCount = compatibility.data?.checks.filter(check => check.status === 'unsupported').length ?? 0
  const panelEntries: PanelEntry[] = [
    ...resourceSections
      .filter(section => domainView || resources.advanced || section !== 'boot')
      .map((section): PanelEntry => ({
        id: section,
        label: e(section),
        current: domainView ? xmlSelection?.id === `resource:${section}` : !current && panel === section,
        disabled: domainView && !outline?.ranges.get(`resource:${section}`)?.length,
        marker: domainView ? undefined : markers.sections.get(section),
        invalid: !domainView && section !== 'boot' && invalidTuning[section]
      })),
    ...(domainView || !hostCurrent
      ? []
      : [
          {
            id: 'host' as const,
            label: tHost('title'),
            current: !current && panel === 'host',
            hint: unsupportedCount > 0 ? String(unsupportedCount) : undefined,
            marker:
              markers.unsupportedElsewhere.length > 0
                ? { pending: markers.platform, unsupported: markers.unsupportedElsewhere }
                : undefined
          }
        ])
  ].filter(entry => `${entry.label} ${entry.id}`.toLowerCase().includes(needle))

  const deviceName = (id: string) => devices.find(item => item.id === id)?.row.name
  const settingNames: Record<string, string> = {
    'setting:cpu': e('model'),
    'setting:vcpus': t('resources.vcpus'),
    'setting:firmware': tHost('firmware'),
    'setting:launchSecurity': tHost('launchSecurity')
  }
  const areaNames: Record<string, string> = {
    processor: e('cpu'),
    memory: e('ram'),
    boot: e('boot'),
    platform: t('pending.platform')
  }
  const pendingName = (change: VirtualMachinePendingChange) => {
    if (change.scope === 'device') return deviceName(change.id) ?? change.summary ?? change.id
    return areaNames[change.area ?? 'platform'] ?? change.id
  }
  const pendingTarget = (change: VirtualMachinePendingChange) => {
    if (change.scope === 'device') return deviceName(change.id) ? () => select(change.id) : undefined
    const section = change.area ? areaSections[change.area] : undefined
    return section && panelEntries.some(entry => entry.id === section) ? () => openPanel(section) : undefined
  }
  const checkTarget = (subject: string) => {
    if (subject === 'setting:cpu' || subject === 'setting:vcpus') return () => openPanel('cpu')
    return deviceName(subject) ? () => select(subject) : undefined
  }

  const add = allowXml ? (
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
      <span className='truncate'>{t('list.add')}</span>
    </Button>
  ) : null
  const navigation = (
    <HardwareNavigation
      filter={filter}
      onFilter={setFilter}
      actions={
        allowXml ? (
          <div className='grid grid-cols-[minmax(0,1fr)_auto] gap-2'>
            {add}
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
          </div>
        ) : null
      }
      panels={panelEntries}
      onPanel={next => (domainView ? selectXml(`resource:${next}`) : openPanel(next))}
      rows={visibleRows}
      isCurrent={id => (domainView ? xmlSelection?.id === id : current?.id === id)}
      onRow={id => (domainView ? selectXml(id) : select(id))}
      markers={domainView ? undefined : markers.devices}
    />
  )

  let detail: ReactNode
  if (device && current) {
    detail = (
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
            const result = await previewDefinition(hostId, uuid, pendingChange())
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
        extras={
          savedDevice && tuning ? (
            <DeviceTuning
              machine={{ hostId, uuid }}
              device={savedDevice}
              running={savedDefinition.running}
              tuning={tuning}
              disabled={disabled}
            />
          ) : null
        }
      />
    )
  } else if (panel === 'host') {
    detail = (
      <>
        <div className='grid gap-1'>
          <h2 className='text-xl font-medium'>{tHost('title')}</h2>
          <p className='text-xs text-foreground-muted'>{tHost('description')}</p>
        </div>
        <HostSupportPanel
          query={compatibility}
          nameOf={subject => settingNames[subject] ?? deviceName(subject) ?? subject}
          onSelect={checkTarget}
        />
      </>
    )
  } else {
    detail = (
      <>
        <h2 className='text-xl font-medium'>{e(panel)}</h2>
        <ResourcePanel
          section={panel}
          definition={definition}
          draft={draft}
          state={resources}
          disabled={disabled}
          capacity={capacity}
          cpuModes={supportedOptions?.['cpu.mode']}
          devices={devices}
          update={update}
          tuning={tuning}
        />
        {invalid || Object.keys(deviceFieldErrors(errors, '')).length ? (
          <p
            role='alert'
            className='text-danger'
          >
            {e('invalid')}
          </p>
        ) : null}
      </>
    )
  }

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
              {/* Each pane scrolls to the window's edge, so it ends with the page's own bottom space. */}
              <div className='@min-[640px]:lg:pb-16'>{navigation}</div>
            </aside>
            {domainView ? (
              <div
                data-machine-device-detail
                className='flex min-h-0 min-w-0 flex-1 flex-col gap-3 @min-[640px]:lg:pb-2'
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
                {domainProblem ? (
                  <p
                    role='alert'
                    className='text-danger text-sm'
                  >
                    {t(`errors.${domainProblem}`)}
                  </p>
                ) : null}
                {invalidElsewhereNotice}
              </div>
            ) : (
              <div
                data-machine-device-detail
                className='min-w-0 @min-[640px]:lg:scrollbar-thin @min-[640px]:lg:min-h-0 @min-[640px]:lg:overflow-y-auto @min-[640px]:lg:overscroll-contain @min-[640px]:lg:pe-3 @min-[640px]:lg:[scrollbar-gutter:stable]'
              >
                <div className='flex min-w-0 flex-col gap-5 @min-[640px]:lg:pb-16'>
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
                  {invalidElsewhereNotice}
                  <PendingChangesNotice
                    pending={pending.data}
                    nameOf={pendingName}
                    onSelect={pendingTarget}
                    onDiscard={hostCurrent ? discardPending : undefined}
                    discarding={discarding}
                    unsavedEdits={changeCount > 0}
                  />
                  {savedDefinition.running && pendingCount(pending.data) === 0 ? (
                    <div className='flex items-center gap-2 text-xs text-foreground-muted'>
                      <IconClockHour4 className='size-4 shrink-0' />
                      {t('note')}
                    </div>
                  ) : null}
                  {detail}
                </div>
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
            saveDisabled={localInvalid || (!domainEdited && invalid) || tuningInvalid}
            note={definition.running && definitionChanges > 0 ? t('note') : undefined}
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
        names={{
          [resourcesRowId]: t('list.resources'),
          ...Object.fromEntries(devices.map(item => [item.id, item.reviewName]))
        }}
        domainEdited={domainEdited}
        localDomainBefore={domainBaseline}
        localDomainAfter={domainText}
        tuningItems={tuningItems}
        disabled={disabled || (!domainEdited && invalid) || localInvalid || tuningInvalid}
        onClose={() => setReview(false)}
        onSave={() => {
          setReview(false)
          void (definitionChanges === 0 ? applyTuning() : apply())
        }}
      />
      {allowXml ? (
        <AddDeviceDialog
          open={addOpen}
          onOpenChange={setAddOpen}
          onPick={kind => void pickDevice(kind)}
        />
      ) : null}
      <UnsavedChangesGuard
        dirty={changeCount > 0}
        onDiscard={discardAll}
      />
    </>
  )
}

/**
 * Edits a machine's CPU, memory and devices: a list of devices, the selected one in a detail pane (settings or XML),
 * and one draft applied as a single change. An owner gets it without the XML, the tuning and the storage of a disk,
 * which only administrators may read: `allowXml` says which of the two it is.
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
  const tuning = useTuningDraft(hostId, uuid, allowXml && definition?.persistent === true)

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
        tuning={allowXml ? tuning : null}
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
