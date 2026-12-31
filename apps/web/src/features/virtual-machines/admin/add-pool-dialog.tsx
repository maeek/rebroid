'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { DialogActions } from '@/components/ui/dialog-actions'
import { DialogForm, FormDialog } from '@/components/ui/form-dialog'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { Notice } from '@/components/ui/notice'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { useAction } from '@/hooks/use-action'
import { toast } from '@/hooks/use-toast'
import { createStoragePoolAction } from '@/server/orchestrator/virtual-machines/actions/storage-pool-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { storagePoolNameIssue, storagePoolPathIssue } from '@/shared/model/virtual-machines/storage-pool-input'
import { HostName } from '@/shared/ui/host-name'

/** A host a pool can be created on. */
type PoolHostOption = { hostId: string; name: string }

type Draft = { hostId: string; name: string; path: string; autostart: boolean; start: boolean }

type AddPoolProps = {
  hosts: readonly PoolHostOption[]
  /** The host the grid is filtered to, when it is one of `hosts`. */
  defaultHostId?: string
  onOpenChange: (open: boolean) => void
  /** Called with the new pool after it is created, in place of refreshing the page. */
  onCreated?: (pool: { uuid: string; name: string }) => void
}

const AddPoolForm = ({ hosts, defaultHostId, onOpenChange, onCreated }: AddPoolProps) => {
  const t = useTranslations('virtualMachines.admin.pools.add')
  const router = useRouter()
  const initialHost = hosts.find(host => host.hostId === defaultHostId)?.hostId ?? hosts[0]?.hostId ?? ''
  const [draft, setDraft] = useState<Draft>({
    hostId: initialHost,
    name: '',
    path: '',
    autostart: true,
    start: true
  })
  const [touched, setTouched] = useState({ name: false, path: false })
  const { run, pending, failure, clearFailure } = useAction()
  const set = (patch: Partial<Draft>) => {
    clearFailure()
    setDraft(current => ({ ...current, ...patch }))
  }

  const hostId = hosts.some(host => host.hostId === draft.hostId) ? draft.hostId : initialHost
  const name = draft.name.trim()
  const path = draft.path.trim()
  const nameIssue = storagePoolNameIssue(name)
  const pathIssue = storagePoolPathIssue(path)
  const taken = failure?.details?.code === 'conflict'
  const ready = hostId !== '' && nameIssue === null && pathIssue === null

  const nameError =
    (touched.name && nameIssue ? t(`errors.${nameIssue}`) : undefined) ?? (taken ? t('errors.nameTaken') : undefined)
  const pathError = touched.path && pathIssue ? t(`errors.${pathIssue}`) : undefined

  const submit = async () => {
    if (!ready) return
    await run(async () => {
      const { pool } = unwrapActionResult(
        await createStoragePoolAction({
          hostId,
          pool: {
            name,
            type: 'dir',
            path,
            autostart: draft.autostart,
            start: draft.start
          }
        })
      )
      toast({ title: t('created', { name: pool.name }), variant: 'success' })
      onOpenChange(false)
      if (onCreated) onCreated(pool)
      else router.refresh()
    })
  }

  if (hosts.length === 0)
    return (
      <>
        <Notice
          tone='warning'
          title={t('noHosts')}
        />
        <DialogActions />
      </>
    )
  return (
    <DialogForm
      browserValidation
      submitLabel={t('submit')}
      pendingLabel={t('pending')}
      submitDisabled={!ready}
      pending={pending}
      failure={taken ? null : failure}
      failed={failure !== null}
      onSubmit={() => void submit()}
    >
      <FormField
        layout='vertical'
        label={t('host')}
        required
      >
        <Select
          value={hostId}
          onValueChange={value => set({ hostId: value })}
        >
          <SelectTrigger className='w-full'>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {hosts.map(host => (
              <SelectItem
                key={host.hostId}
                value={host.hostId}
              >
                <HostName
                  hostId={host.hostId}
                  name={host.name}
                />
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </FormField>
      <FormField
        layout='vertical'
        label={t('name')}
        description={t('nameDescription')}
        required
        error={nameError}
      >
        <Input
          name='name'
          required
          maxLength={64}
          autoComplete='off'
          autoCapitalize='none'
          spellCheck={false}
          value={draft.name}
          onChange={event => set({ name: event.target.value })}
          onBlur={() => setTouched(current => ({ ...current, name: true }))}
        />
      </FormField>
      <FormField
        layout='vertical'
        label={t('type')}
      >
        <Input
          name='type'
          value={t('typeDirectory')}
          readOnly
          disabled
        />
      </FormField>
      <FormField
        layout='vertical'
        label={t('path')}
        description={t('pathDescription')}
        required
        error={pathError}
      >
        <Input
          name='path'
          required
          autoComplete='off'
          autoCapitalize='none'
          spellCheck={false}
          placeholder={t('pathPlaceholder')}
          className='font-mono'
          value={draft.path}
          onChange={event => set({ path: event.target.value })}
          onBlur={() => setTouched(current => ({ ...current, path: true }))}
        />
      </FormField>
      <FormField
        layout='horizontal'
        label={t('autostart')}
        description={t('autostartDescription')}
        controlId='add-pool-autostart'
      >
        <Switch
          id='add-pool-autostart'
          checked={draft.autostart}
          onCheckedChange={autostart => set({ autostart })}
        />
      </FormField>
      <FormField
        layout='horizontal'
        label={t('start')}
        description={t('startDescription')}
        controlId='add-pool-start'
      >
        <Switch
          id='add-pool-start'
          checked={draft.start}
          onCheckedChange={start => set({ start })}
        />
      </FormField>
    </DialogForm>
  )
}

/**
 * Creates a directory pool on a connected host. Name and path are checked as they are typed (after the field was
 * left once), and again by the server action and the orchestrator. A name the host already uses comes back as a
 * conflict and is shown on the name field.
 */
export const AddPoolDialog = ({ open, ...form }: AddPoolProps & { open: boolean }) => {
  const t = useTranslations('virtualMachines.admin.pools.add')
  return (
    <FormDialog
      open={open}
      onOpenChange={form.onOpenChange}
      title={t('title')}
      description={t('description')}
      size='xl'
    >
      <AddPoolForm {...form} />
    </FormDialog>
  )
}
