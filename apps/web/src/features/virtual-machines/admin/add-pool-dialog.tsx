'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { DialogHeader } from '@/components/ui/dialog'
import { DialogActions } from '@/components/ui/dialog-actions'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { Notice } from '@/components/ui/notice'
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogTitle,
  useResponsiveDialogMode
} from '@/components/ui/responsive-dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { toast } from '@/hooks/use-toast'
import { cn } from '@/lib/utils'
import { createStoragePoolAction } from '@/server/orchestrator/virtual-machines/actions/storage-pool-actions'
import { storagePoolNameIssue, storagePoolPathIssue } from '@/shared/model/virtual-machines/storage-pool-input'
import type { ActionError } from '@/shared/actions/action-result'

/** A host a pool can be created on. */
export type PoolHostOption = { hostId: string; name: string }

type Draft = { hostId: string; name: string; path: string; autostart: boolean; start: boolean }

const Body = ({ children }: { children: React.ReactNode }) => {
  const mode = useResponsiveDialogMode()
  return <div className={cn('grid gap-4', mode === 'drawer' && 'min-h-0 overflow-y-auto px-5 pb-5')}>{children}</div>
}

/**
 * Creates a directory pool on a connected host. Name and path are checked as they are typed (after the field was
 * left once), and again by the server action and the orchestrator. A name the host already uses comes back as a
 * conflict and is shown on the name field.
 */
export const AddPoolDialog = ({
  open,
  hosts,
  defaultHostId,
  onOpenChange,
  onCreated
}: {
  open: boolean
  hosts: readonly PoolHostOption[]
  /** The host the grid is filtered to, when it is one of `hosts`. */
  defaultHostId?: string
  onOpenChange: (open: boolean) => void
  /** Called with the new pool after it is created, in place of refreshing the page. */
  onCreated?: (pool: { uuid: string; name: string }) => void
}) => {
  const t = useTranslations('virtualMachines.admin.pools.add')
  const router = useRouter()
  const initialHost = hosts.find(host => host.hostId === defaultHostId)?.hostId ?? hosts[0]?.hostId ?? ''
  const emptyDraft: Draft = { hostId: initialHost, name: '', path: '', autostart: true, start: true }
  const [draft, setDraft] = useState(emptyDraft)
  const [touched, setTouched] = useState({ name: false, path: false })
  const [pending, setPending] = useState(false)
  const [failure, setFailure] = useState<ActionError | null>(null)
  const set = (patch: Partial<Draft>) => {
    setFailure(null)
    setDraft(current => ({ ...current, ...patch }))
  }

  const hostId = hosts.some(host => host.hostId === draft.hostId) ? draft.hostId : initialHost
  const name = draft.name.trim()
  const path = draft.path.trim()
  const nameIssue = storagePoolNameIssue(name)
  const pathIssue = storagePoolPathIssue(path)
  const taken = failure?.code === 'conflict'
  const general = failure && !taken ? failure : null
  const ready = hostId !== '' && nameIssue === null && pathIssue === null

  const nameError =
    (touched.name && nameIssue ? t(`errors.${nameIssue}`) : undefined) ?? (taken ? t('errors.nameTaken') : undefined)
  const pathError = touched.path && pathIssue ? t(`errors.${pathIssue}`) : undefined

  const submit = async () => {
    if (!ready || pending) return
    setPending(true)
    setFailure(null)
    try {
      const result = await createStoragePoolAction(hostId, {
        name,
        type: 'dir',
        path,
        autostart: draft.autostart,
        start: draft.start
      })
      if (!result.ok) {
        setFailure(result.error)
        return
      }
      toast({ title: t('created', { name: result.data.pool.name }), variant: 'success' })
      onOpenChange(false)
      if (onCreated) onCreated(result.data.pool)
      else router.refresh()
    } finally {
      setPending(false)
    }
  }

  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={next => {
        if (!pending) onOpenChange(next)
      }}
      onOpenChangeComplete={next => {
        if (next) return
        setDraft(emptyDraft)
        setTouched({ name: false, path: false })
        setFailure(null)
      }}
    >
      <ResponsiveDialogContent
        dialogClassName='sm:max-w-xl'
        drawerClassName='max-h-[92dvh]'
      >
        <Body>
          <DialogHeader>
            <ResponsiveDialogTitle className='pe-8'>{t('title')}</ResponsiveDialogTitle>
            <ResponsiveDialogDescription>{t('description')}</ResponsiveDialogDescription>
          </DialogHeader>
          {hosts.length === 0 ? (
            <>
              <Notice
                tone='warning'
                title={t('noHosts')}
              />
              <DialogActions onCancel={() => onOpenChange(false)} />
            </>
          ) : (
            <form
              className='grid min-w-0 gap-4'
              onSubmit={event => {
                event.preventDefault()
                void submit()
              }}
            >
              <fieldset
                disabled={pending}
                className='grid min-w-0 gap-4'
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
                          {host.name}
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
              </fieldset>
              {general ? (
                <Notice
                  tone='danger'
                  title={general.message}
                  requestId={general.requestId}
                />
              ) : null}
              <DialogActions
                onCancel={() => onOpenChange(false)}
                cancelDisabled={pending}
                disabled={!ready}
                pending={pending}
                pendingLabel={t('pending')}
                submitLabel={t('submit')}
              />
            </form>
          )}
        </Body>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  )
}
