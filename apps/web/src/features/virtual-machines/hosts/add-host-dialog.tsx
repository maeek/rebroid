'use client'

import { useRef, useState } from 'react'
import { IconLoader2 } from '@tabler/icons-react'
import { useQueryClient } from '@tanstack/react-query'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { DialogFooter, DialogHeader } from '@/components/ui/dialog'
import { DialogActions } from '@/components/ui/dialog-actions'
import { Disclosure, DisclosureChevron, DisclosureSummary } from '@/components/ui/disclosure'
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
import { toast } from '@/hooks/use-toast'
import { cn } from '@/lib/utils'
import { createHostAction } from '@/server/orchestrator/virtual-machines/actions/host-actions'
import { HostAccessKey } from './host-access-key'
import { virtualMachineHostsQueryKey } from './host-model'
import type { ActionError } from '@/shared/actions/action-result'
import type { VirtualMachineCreatedHost, VirtualMachineHost } from '@/shared/contracts/virtual-machines'

type Draft = { name: string; address: string; port: string; username: string; poolSize: string; fingerprint: string }

const emptyDraft: Draft = { name: '', address: '', port: '22', username: '', poolSize: '3', fingerprint: '' }

const Body = ({ children }: { children: React.ReactNode }) => {
  const mode = useResponsiveDialogMode()
  return <div className={cn('grid gap-4', mode === 'drawer' && 'min-h-0 overflow-y-auto px-5 pb-5')}>{children}</div>
}

const toInput = (draft: Draft) => ({
  name: draft.name.trim(),
  address: draft.address.trim(),
  username: draft.username.trim(),
  port: Number(draft.port),
  poolSize: Number(draft.poolSize),
  ...(draft.fingerprint.trim() ? { hostKeyFingerprint: draft.fingerprint.trim() } : {})
})

const WaitingForConnection = ({ host }: { host: VirtualMachineHost | undefined }) => {
  const t = useTranslations('virtualMachines.hosts.addDialog')
  const connected = host?.state.state === 'connected'
  if (connected)
    return (
      <Notice
        tone='success'
        title={t('connected')}
        description={t('connectedDescription', { name: host.name })}
      />
    )
  return (
    <div
      role='status'
      className='flex items-center gap-3 rounded-panel bg-surface-band px-4 py-3'
    >
      <IconLoader2
        aria-hidden='true'
        className='size-4 shrink-0 animate-spin text-foreground-muted motion-reduce:animate-none'
      />
      <div className='grid min-w-0 gap-0.5'>
        <p className='text-sm font-medium'>{t('waiting')}</p>
        <p className='text-xs text-foreground-muted'>{t('waitingDescription')}</p>
      </div>
    </div>
  )
}

/** Two steps: the host's connection details, then the key to authorize on it while Rebroid waits for the first connection. */
export const AddHostDialog = ({
  open,
  hosts,
  onOpenChange
}: {
  open: boolean
  hosts: VirtualMachineHost[]
  onOpenChange: (open: boolean) => void
}) => {
  const t = useTranslations('virtualMachines.hosts.addDialog')
  const queryClient = useQueryClient()
  const router = useRouter()
  const nameRef = useRef<HTMLInputElement>(null)
  const [draft, setDraft] = useState(emptyDraft)
  const [pending, setPending] = useState(false)
  const [failure, setFailure] = useState<ActionError | null>(null)
  const [created, setCreated] = useState<VirtualMachineCreatedHost | null>(null)
  const set = (patch: Partial<Draft>) => setDraft(current => ({ ...current, ...patch }))
  const ready = draft.name.trim() !== '' && draft.address.trim() !== '' && draft.username.trim() !== ''

  const submit = async () => {
    if (!ready || pending) return
    setPending(true)
    setFailure(null)
    try {
      const result = await createHostAction(toInput(draft))
      if (!result.ok) {
        setFailure(result.error)
        return
      }
      setCreated(result.data)
      await queryClient.invalidateQueries({ queryKey: virtualMachineHostsQueryKey })
      toast({ title: t('toastCreated', { name: result.data.name }), variant: 'success' })
    } finally {
      setPending(false)
    }
  }

  const fieldError = (field: string) => failure?.fieldErrors?.[field]?.[0]
  const general = failure && !failure.fieldErrors ? failure : null
  const liveHost = created ? hosts.find(host => host.id === created.id) : undefined

  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={next => {
        if (!pending) onOpenChange(next)
      }}
      onOpenChangeComplete={next => {
        if (next) return
        setDraft(emptyDraft)
        setFailure(null)
        setCreated(null)
      }}
    >
      <ResponsiveDialogContent
        dialogClassName='sm:max-w-2xl'
        drawerClassName='max-h-[92dvh]'
      >
        {created ? (
          <Body>
            <DialogHeader>
              <ResponsiveDialogTitle className='min-w-0 pe-8 [overflow-wrap:anywhere]'>
                {t('keyTitle', { name: created.name })}
              </ResponsiveDialogTitle>
              <ResponsiveDialogDescription>{t('keyDescription')}</ResponsiveDialogDescription>
            </DialogHeader>
            <HostAccessKey
              hostId={created.id}
              seed={created}
            />
            <WaitingForConnection host={liveHost} />
            <DialogFooter>
              <Button
                type='button'
                variant='secondary'
                onClick={() => onOpenChange(false)}
              >
                {t('done')}
              </Button>
              <Button
                type='button'
                onClick={() => {
                  onOpenChange(false)
                  router.push(`/virtual-machines/hosts/${encodeURIComponent(created.id)}`)
                }}
              >
                {t('openHost')}
              </Button>
            </DialogFooter>
          </Body>
        ) : (
          <Body>
            <DialogHeader>
              <ResponsiveDialogTitle className='pe-8'>{t('title')}</ResponsiveDialogTitle>
              <ResponsiveDialogDescription>{t('description')}</ResponsiveDialogDescription>
            </DialogHeader>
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
                  label={t('name')}
                  required
                  error={fieldError('name')}
                >
                  <Input
                    ref={nameRef}
                    name='name'
                    required
                    maxLength={80}
                    autoComplete='off'
                    value={draft.name}
                    onChange={event => set({ name: event.target.value })}
                  />
                </FormField>
                <div className='grid min-w-0 gap-4 sm:grid-cols-[minmax(0,1fr)_7rem]'>
                  <FormField
                    layout='vertical'
                    label={t('address')}
                    required
                    error={fieldError('address')}
                  >
                    <Input
                      name='address'
                      required
                      autoComplete='off'
                      autoCapitalize='none'
                      spellCheck={false}
                      value={draft.address}
                      onChange={event => set({ address: event.target.value })}
                    />
                  </FormField>
                  <FormField
                    layout='vertical'
                    label={t('port')}
                    error={fieldError('port')}
                  >
                    <Input
                      name='port'
                      type='number'
                      inputMode='numeric'
                      min={1}
                      max={65_535}
                      value={draft.port}
                      onChange={event => set({ port: event.target.value })}
                    />
                  </FormField>
                </div>
                <FormField
                  layout='vertical'
                  label={t('username')}
                  required
                  error={fieldError('username')}
                >
                  <Input
                    name='username'
                    required
                    autoComplete='off'
                    autoCapitalize='none'
                    spellCheck={false}
                    value={draft.username}
                    onChange={event => set({ username: event.target.value })}
                  />
                </FormField>
                <Disclosure className='grid gap-4'>
                  <DisclosureSummary className='flex items-center gap-2 text-sm font-medium'>
                    <DisclosureChevron direction='right' />
                    {t('advanced')}
                  </DisclosureSummary>
                  <div className='grid min-w-0 gap-4 pt-4'>
                    <FormField
                      layout='vertical'
                      label={t('poolSize')}
                      description={t('poolSizeDescription')}
                      error={fieldError('poolSize')}
                    >
                      <Input
                        name='poolSize'
                        type='number'
                        inputMode='numeric'
                        min={1}
                        max={4}
                        value={draft.poolSize}
                        onChange={event => set({ poolSize: event.target.value })}
                      />
                    </FormField>
                    <FormField
                      layout='vertical'
                      label={t('fingerprint')}
                      description={t('fingerprintDescription')}
                      error={fieldError('hostKeyFingerprint')}
                    >
                      <Input
                        name='hostKeyFingerprint'
                        autoComplete='off'
                        autoCapitalize='none'
                        spellCheck={false}
                        className='font-mono'
                        value={draft.fingerprint}
                        onChange={event => set({ fingerprint: event.target.value })}
                      />
                    </FormField>
                  </div>
                </Disclosure>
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
          </Body>
        )}
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  )
}
