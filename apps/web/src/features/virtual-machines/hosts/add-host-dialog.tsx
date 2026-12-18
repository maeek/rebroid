'use client'

import { useRef, useState } from 'react'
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
import { HostConnectStatus } from './host-connect-status'
import { hostKeyUnavailable, virtualMachineHostsQueryKey } from './host-model'
import { KeyChangedNotice, KeyUnavailableNotice } from './host-sections'
import type { ActionError } from '@/shared/actions/action-result'
import type {
  VirtualMachineCreatedHost,
  VirtualMachineHost,
  VirtualMachineHostPublicKey
} from '@/shared/contracts/virtual-machines'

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

export type Step = 'details' | 'authorize' | 'connect'
const steps: Step[] = ['details', 'authorize', 'connect']

/** The three steps, with the current one marked for assistive technology. */
const Stepper = ({ current }: { current: Step }) => {
  const t = useTranslations('virtualMachines.hosts.addDialog')
  const index = steps.indexOf(current)
  return (
    <nav aria-label={t('stepsLabel')}>
      <p className='sr-only'>
        {t('stepOf', { current: String(index + 1), total: String(steps.length), name: t(`steps.${current}`) })}
      </p>
      <ol
        aria-hidden='true'
        className='flex min-w-0 items-center gap-2 text-xs'
      >
        {steps.map((step, position) => (
          <li
            key={step}
            data-step={step}
            data-current={step === current || undefined}
            className={cn(
              'flex min-w-0 items-center gap-2',
              step === current ? 'font-medium text-foreground' : 'text-foreground-muted',
              step !== current && 'max-sm:hidden'
            )}
          >
            <span
              className={cn(
                'grid size-5 shrink-0 place-items-center rounded-full border text-[0.6875rem] tabular-nums',
                step === current ? 'border-primary bg-primary text-primary-foreground' : 'border-surface-border',
                position < index && 'border-success/40 bg-success/12 text-success'
              )}
            >
              {position + 1}
            </span>
            <span className='truncate'>{t(`steps.${step}`)}</span>
            {position < steps.length - 1 ? (
              <span
                aria-hidden='true'
                className='h-px w-6 shrink-0 bg-surface-border max-sm:hidden'
              />
            ) : null}
          </li>
        ))}
      </ol>
    </nav>
  )
}

/**
 * Three steps that end when the first connection succeeds: the connection details, the key to authorize on the host,
 * and the live connection status. The host is saved when the first step is submitted, because that is when its key
 * exists; after that the dialog follows the host's state.
 */
export const AddHostDialog = ({
  open,
  hosts,
  onOpenChange,
  initial
}: {
  open: boolean
  hosts: VirtualMachineHost[]
  onOpenChange: (open: boolean) => void
  /** Opens past the first step with a host already added, for previews. */
  initial?: { created: VirtualMachineCreatedHost; step: Step }
}) => {
  const t = useTranslations('virtualMachines.hosts.addDialog')
  const queryClient = useQueryClient()
  const router = useRouter()
  const nameRef = useRef<HTMLInputElement>(null)
  const [draft, setDraft] = useState(emptyDraft)
  const [pending, setPending] = useState(false)
  /** A key generated from this dialog; it replaces the one the host came with and is not read back. */
  const [freshKey, setFreshKey] = useState<VirtualMachineHostPublicKey | null>(null)
  const [failure, setFailure] = useState<ActionError | null>(null)
  const [created, setCreated] = useState<VirtualMachineCreatedHost | null>(initial?.created ?? null)
  const [step, setStep] = useState<Step>(initial?.step ?? 'details')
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
      setStep('authorize')
      await queryClient.invalidateQueries({ queryKey: virtualMachineHostsQueryKey })
      toast({ title: t('toastCreated', { name: result.data.name }), variant: 'success' })
    } finally {
      setPending(false)
    }
  }

  const fieldError = (field: string) => failure?.fieldErrors?.[field]?.[0]
  const general = failure && !failure.fieldErrors ? failure : null
  const liveHost: VirtualMachineHost | undefined = created
    ? (hosts.find(host => host.id === created.id) ?? created)
    : undefined
  const connected = liveHost?.state.state === 'connected'
  const current: Step = created && connected ? 'connect' : step

  let stepContent: React.ReactNode = null
  let stepFooter: React.ReactNode = null
  if (created && liveHost) {
    if (current === 'authorize') {
      stepContent = (
        <HostAccessKey
          hostId={created.id}
          username={created.remote?.username ?? ''}
          seed={created}
          fixed={freshKey ?? undefined}
        />
      )
      stepFooter = (
        <>
          <Button
            type='button'
            variant='secondary'
            onClick={() => onOpenChange(false)}
          >
            {t('finishLater')}
          </Button>
          <Button
            type='button'
            onClick={() => setStep('connect')}
          >
            {t('keyAdded')}
          </Button>
        </>
      )
    } else if (connected) {
      stepContent = (
        <Notice
          tone='success'
          title={t('connected')}
          description={t('connectedDescription', { name: created.name })}
        />
      )
      stepFooter = (
        <Button
          type='button'
          onClick={() => {
            onOpenChange(false)
            router.push(`/virtual-machines/hosts/${encodeURIComponent(created.id)}`)
          }}
        >
          {t('done')}
        </Button>
      )
    } else {
      stepContent = (
        <div className='grid min-w-0 gap-4'>
          {liveHost.state.state === 'host-key-changed' ? <KeyChangedNotice host={liveHost} /> : null}
          {hostKeyUnavailable(liveHost) ? (
            <KeyUnavailableNotice
              host={liveHost}
              onRekeyed={setFreshKey}
            />
          ) : null}
          <HostConnectStatus host={liveHost} />
        </div>
      )
      stepFooter = (
        <>
          <Button
            type='button'
            variant='secondary'
            onClick={() => setStep('authorize')}
          >
            {t('back')}
          </Button>
          <Button
            type='button'
            variant='secondary'
            onClick={() => onOpenChange(false)}
          >
            {t('finishLater')}
          </Button>
        </>
      )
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
        setFailure(null)
        setCreated(null)
        setStep('details')
      }}
    >
      <ResponsiveDialogContent
        dialogClassName='sm:max-w-2xl'
        drawerClassName='max-h-[92dvh]'
      >
        {created && liveHost ? (
          <Body>
            <Stepper current={current} />
            <DialogHeader>
              <ResponsiveDialogTitle className='min-w-0 pe-8 [overflow-wrap:anywhere]'>
                {t(current === 'authorize' ? 'authorizeTitle' : 'connectTitle', { name: created.name })}
              </ResponsiveDialogTitle>
              <ResponsiveDialogDescription>
                {t(current === 'authorize' ? 'authorizeDescription' : 'connectDescription')}
              </ResponsiveDialogDescription>
            </DialogHeader>
            {stepContent}
            <DialogFooter>{stepFooter}</DialogFooter>
          </Body>
        ) : (
          <Body>
            <Stepper current='details' />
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
