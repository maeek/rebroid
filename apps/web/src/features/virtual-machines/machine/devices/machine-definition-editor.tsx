'use client'

import { useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { Notice } from '@/components/ui/notice'
import { Skeleton } from '@/components/ui/skeleton'
import { useFailureText } from '@/hooks/use-failure-text'
import { useSaveFeedback } from '@/hooks/use-save-feedback'
import { toast } from '@/hooks/use-toast'
import { updateVirtualMachineDefinitionAction } from '@/server/orchestrator/virtual-machines/actions/machine-actions'
import { ActionResultError } from '@/shared/actions/action-result'
import { isVirtualMachineHostCurrent } from '@/shared/model/machines/machine-list-item'
import { UnsavedChangesBar } from '@/shared/ui/settings/unsaved-changes-bar'
import { UnsavedChangesGuard } from '@/shared/ui/unsaved-changes-dialog'
import { noHardwareLinks, type MachineHardwareLinks } from '../../admin/hardware-links'
import { AddDeviceDialog } from './add-device-dialog'
import {
  addDevice,
  buildChange,
  countChanges,
  effectiveFields,
  effectiveResources,
  emptyDraft,
  isDeviceModified,
  removeDevice,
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
import { DeviceDetail, ResourcesDetail } from './device-detail'
import { deviceFieldErrors } from './device-fields'
import { definitionDeviceItem, type HardwareLabel } from './device-items'
import { DeviceList, type DeviceItem } from './device-list'
import { machineDefinitionQueryKey, useMachineDefinition } from './use-machine-definition'
import { xmlWellFormed } from './xml-well-formed'
import type { HostReadStatus, VirtualMachineDefinition } from '@/shared/contracts/virtual-machines'

const mergeErrors = (local: DraftErrors, server: DraftErrors): DraftErrors => {
  const merged: DraftErrors = { ...local }
  for (const [key, codes] of Object.entries(server)) {
    merged[key] = [...new Set([...(merged[key] ?? []), ...codes])]
  }
  return merged
}

const hasErrorsFor = (errors: DraftErrors, id: string) => Object.keys(errors).some(key => key.startsWith(`${id}/`))

const DefinitionEditor = ({
  hostId,
  uuid,
  definition,
  hostCurrent,
  links,
  onReload
}: {
  hostId: string
  uuid: string
  definition: VirtualMachineDefinition
  hostCurrent: boolean
  links: MachineHardwareLinks
  onReload: () => Promise<unknown>
}) => {
  const t = useTranslations('virtualMachines.machine.devices')
  const tHardware = useTranslations('virtualMachines.admin.machine.hardware')
  const failureText = useFailureText()
  const queryClient = useQueryClient()
  const [draft, setDraftState] = useState<Draft>(emptyDraft)
  const [serverErrors, setServerErrors] = useState<DraftErrors>({})
  const [conflict, setConflict] = useState(false)
  const [selectedId, setSelectedId] = useState(resourcesRowId)
  const [detailOpen, setDetailOpen] = useState(false)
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
  const localInvalid = Object.keys(localErrors).length > 0
  const changeCount = countChanges(draft)
  const disabled = saving || !hostCurrent

  type Row = { id: string; kind: DeviceKind | 'resources'; item: DeviceItem; removed: boolean }
  const label: HardwareLabel = key => tHardware(key as never)
  const named = (kind: DeviceKind, fields: DeviceFields) =>
    definitionDeviceItem(kind, fields, links, label, t('list.newDevice'))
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
        detail: (({ vcpus, memoryMiB }: Resources) => `${vcpus} vCPU · ${memoryMiB} MiB`)(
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
          ...named(device.kind, effectiveFields(device, draft)),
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
        ...named(added.kind, added.fields),
        added: true,
        invalid: hasErrorsFor(errors, added.id)
      }
    }))
  ]
  const current = rows.find(row => row.id === selectedId) ?? rows[0]
  const savedDevice = definition.devices.find(device => device.id === current?.id)
  const addedDevice = draft.added.find(added => added.id === current?.id)
  const device = savedDevice ?? addedDevice

  const select = (id: string) => {
    setSelectedId(id)
    setDetailOpen(true)
  }

  const apply = async () => {
    saveFeedback.resetSaveFeedback()
    setSaving(true)
    setServerErrors({})
    setConflict(false)
    try {
      const result = await updateVirtualMachineDefinitionAction(hostId, uuid, buildChange(definition, draft))
      if (result.ok) {
        const { appliesAt, ...next } = result.data
        queryClient.setQueryData(machineDefinitionQueryKey(hostId, uuid), next)
        void queryClient.invalidateQueries({ queryKey: ['virtual-machines'], exact: false, refetchType: 'inactive' })
        const fresh = emptyDraft()
        setDraftState(fresh)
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
      <div className='grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]'>
        <DeviceList
          items={rows.map(row => row.item)}
          selectedId={current?.id ?? resourcesRowId}
          disabled={disabled}
          compact
          className={detailOpen ? 'max-lg:hidden' : undefined}
          onSelect={select}
          onRestore={id => update(draftNow => restoreDevice(draftNow, id))}
          onAdd={() => setAddOpen(true)}
        />
        <div className={detailOpen ? undefined : 'max-lg:hidden'}>
          {current?.kind === 'resources' ? (
            <ResourcesDetail
              saved={definition.resources}
              resources={effectiveResources(definition.resources, draft)}
              errors={detailErrors}
              disabled={disabled}
              onBack={() => setDetailOpen(false)}
              onChange={(key, value) => update(draftNow => setResource(draftNow, definition.resources, key, value))}
            />
          ) : null}
          {current && current.kind !== 'resources' && device ? (
            <DeviceDetail
              key={current.id}
              device={device}
              kind={current.kind}
              title={t(`kinds.${current.kind}`)}
              draft={draft}
              fields={effectiveFields(device, draft)}
              errors={detailErrors}
              removed={current.removed}
              disabled={disabled}
              onBack={() => setDetailOpen(false)}
              onField={(key: string, value: FieldValue) => update(draftNow => setField(draftNow, device, key, value))}
              onXml={xml => {
                if (savedDevice) update(draftNow => setDeviceXml(draftNow, savedDevice, xml))
              }}
              onRevert={() => update(draftNow => revertDevice(draftNow, device.id))}
              onRemove={() => {
                update(draftNow => removeDevice(draftNow, device.id))
                if (addedDevice) {
                  setSelectedId(resourcesRowId)
                  setDetailOpen(false)
                }
              }}
              onRestore={() => update(draftNow => restoreDevice(draftNow, device.id))}
            />
          ) : null}
        </div>
      </div>
      <AddDeviceDialog
        open={addOpen}
        onOpenChange={setAddOpen}
        onPick={kind => {
          const added = addDevice(draft, kind)
          update(() => added.draft)
          setAddOpen(false)
          select(added.id)
        }}
      />
      <UnsavedChangesBar
        changeCount={changeCount}
        saving={saving}
        saved={saveFeedback.saved}
        disabled={!hostCurrent}
        saveDisabled={localInvalid}
        note={definition.running ? t('note') : undefined}
        onSave={() => void apply()}
        onDiscard={() => update(emptyDraft)}
      />
      <UnsavedChangesGuard
        dirty={changeCount > 0}
        onDiscard={() => update(emptyDraft)}
      />
    </>
  )
}

/**
 * Edits a machine's CPU, memory and devices: a list of devices, the selected one in a detail pane (settings or XML),
 * and one draft applied as a single change. Offered to administrators only; the caller checks that.
 */
export const MachineDefinitionEditor = ({
  hostId,
  uuid,
  host,
  links = noHardwareLinks
}: {
  hostId: string
  uuid: string
  host: HostReadStatus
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
        hostId={hostId}
        uuid={uuid}
        definition={definition}
        hostCurrent={isVirtualMachineHostCurrent(host)}
        links={links}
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
        className='grid gap-3 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]'
      >
        <Skeleton className='h-40' />
        <Skeleton className='h-40' />
      </div>
    )
  }

  return body
}
