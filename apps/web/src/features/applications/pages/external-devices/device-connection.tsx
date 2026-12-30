'use client'

import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { externalDeviceChallengePath, isExternalAdbTcpEndpoint } from '@rebroid/core/android/android-device'
import { IconDots } from '@tabler/icons-react'
import { skipToken, useQuery, useQueryClient } from '@tanstack/react-query'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { MutationButton } from '@/components/ui/mutation-button'
import { MutationSwitch } from '@/components/ui/mutation-switch'
import { Notice } from '@/components/ui/notice'
import { useFailureText } from '@/hooks/use-failure-text'
import { toast } from '@/hooks/use-toast'
import { sendBff } from '@/lib/http/bff'
import { ActionResultError } from '@/shared/actions/action-result'
import { externalDeviceBffPath } from '@/shared/contracts/external-device'
import { externalDeviceViewerHref } from '@/shared/model/applications/external-device-links'
import { RunAwareDescription } from '@/shared/ui/machine-state/machine-run-warning'
import { connectionCopy } from './connection-copy'
import { ConnectionSetupStage } from './connection-setup-art'
import styles from './connection-setup.module.css'
import { DeviceDisconnectButton } from './device-disconnect'
import { RememberDeviceDialog } from './remember-device-dialog'
import { VerificationCodeInput } from './verification-code-input'
import type { ExternalDevice, ExternalVerificationInstructions } from '@/shared/contracts/external-device'
import type { ExternalDeviceVerificationProof } from '@rebroid/core/android/android-device'

type ExternalDeviceInteraction = {
  pending?: string
  error?: string
  failedAction?: string
  requestId?: string
  forgetting?: boolean
  verification?: ExternalVerificationInstructions
}

// Whether the remember dialog is offered for an attachment. The device page remounts this section per attachment when it
// refreshes after verification, so the offer lives in the query cache rather than in the section.
const rememberOfferKey = (attachmentId: string | null | undefined) =>
  ['external-device-remember-offer', attachmentId ?? null] as const

export function ExternalDeviceConnection({
  device,
  enabled,
  canEnroll,
  canConnect,
  rememberDevices = false,
  ownedByCurrentUser,
  viewerAttachmentId,
  onChange,
  onForget
}: {
  device: ExternalDevice
  enabled: boolean
  canEnroll: boolean
  canConnect: boolean
  rememberDevices?: boolean
  ownedByCurrentUser: boolean
  viewerAttachmentId?: string | null
  onChange: (device: ExternalDevice) => void
  onForget: () => void
}) {
  const t = useTranslations('applications.externalDevices')
  const tc = useTranslations('applications.externalDevices.connection')
  const tCopy = useTranslations('applications.externalDevices.copy')
  const failureText = useFailureText()
  const queryClient = useQueryClient()
  const [newEndpoint, setNewEndpoint] = useState<string>()
  const [delivery, setDelivery] = useState<'sent' | 'unconfirmed'>()
  const [code, setCode] = useState('')
  const [codeError, setCodeError] = useState<string>()
  const { data: offerRemember = false } = useQuery<boolean>({
    queryKey: rememberOfferKey(device.connection.attachmentId),
    queryFn: skipToken,
    staleTime: Infinity,
    // A replacement section picks the offer up within this window; an abandoned one expires.
    gcTime: 60_000
  })
  const setOfferRemember = (open: boolean, offeredAttachmentId = device.connection.attachmentId) => {
    if (offeredAttachmentId) queryClient.setQueryData(rememberOfferKey(offeredAttachmentId), open)
  }
  const codeInput = useRef<HTMLInputElement>(null)
  const sentForAttempt = useRef<string | null>(null)
  const submittedCode = useRef<string | null>(null)
  const busy = useRef(false)
  // Aborted on unmount: drops results meant for a section that a refresh has replaced.
  const lifetime = useRef<AbortController | null>(null)
  useEffect(() => {
    const controller = new AbortController()
    lifetime.current = controller
    return () => controller.abort()
  }, [])
  const [{ pending, error, failedAction, requestId, forgetting, verification }, setInteraction] =
    useState<ExternalDeviceInteraction>({})
  const updateInteraction = (patch: ExternalDeviceInteraction) => setInteraction(current => ({ ...current, ...patch }))
  const { state, attemptId, attachmentId, failure } = device.connection
  const ready = state === 'ready' && Boolean(attachmentId)
  const disconnected = state === 'disconnected' || state === 'offline'
  const verifying = state === 'awaiting_verification'
  const step = verifying ? 2 : 1
  const canOpen = canConnect && ownedByCurrentUser
  const phoneVerification = enabled && verifying && canEnroll && attemptId && device.transport === 'tcp'
  const canCheck = enabled && (ready || (attemptId && (verifying || disconnected))) && (canEnroll || canConnect)
  const connectionFailed = disconnected && (state === 'offline' || Boolean(failure) || failedAction === 'connect')
  const { title, help, recovery } = connectionCopy(tCopy, {
    device,
    canEnroll,
    canOpen,
    ownedByCurrentUser,
    editingEndpoint: newEndpoint !== undefined
  })
  const path = `${externalDeviceBffPath}/${encodeURIComponent(device.id)}`
  const canRemember = enabled && rememberDevices && canEnroll
  // Only the owner decides whether workflows may connect a remembered device without them.
  const canAllowWorkflows = canRemember && ownedByCurrentUser && canConnect
  const run = async (action: string, proof?: ExternalDeviceVerificationProof, phoneCode?: string) => {
    if (busy.current) return
    busy.current = true
    const { signal } = lifetime.current ?? new AbortController()
    if (phoneCode) setCodeError(undefined)
    const operation = action === 'request-code' || (proof === 'phone_code' && !phoneCode) ? 'send-code' : action
    updateInteraction({ pending: operation, error: undefined, failedAction: undefined, requestId: undefined })
    try {
      if (action === 'instructions') {
        const instructions = await sendBff<ExternalVerificationInstructions>(path, { action, attemptId })
        updateInteraction({ verification: instructions })
        return
      }
      if (action === 'forget') {
        await sendBff(path, { action })
        onForget()
        return
      }
      let body: Record<string, unknown> = {
        action,
        ...(action === 'connect' && newEndpoint !== undefined && { endpoint: newEndpoint.trim() })
      }
      if (action === 'verify') body = { action, attemptId, proof, code: phoneCode }
      if (action === 'unattended-connect') body = { action, enabled: !device.unattendedConnect }
      // A route refresh can remount Verify while the first notification is in flight.
      const changed =
        action === 'request-code'
          ? await queryClient.fetchQuery({
              queryKey: ['external-device-code-delivery', device.id, attemptId],
              queryFn: () => sendBff<ExternalDevice>(path, { action: 'verify', attemptId, proof: 'phone_code' }),
              staleTime: Infinity,
              gcTime: 120_000,
              retry: false,
              networkMode: 'always'
            })
          : await sendBff<ExternalDevice>(path, body)
      if (signal.aborted) return
      if (action === 'connect') {
        if (changed.connection.state === 'offline' || changed.connection.state === 'disconnected') {
          updateInteraction({ failedAction: 'connect' })
        } else {
          setNewEndpoint(undefined)
        }
      }
      if (operation === 'send-code') setDelivery('sent')
      if (changed.connection.state === 'ready') setCode('')
      // Ask to remember once the person has proved they hold the device.
      if (action === 'verify' && canRemember && changed.connection.state === 'ready' && !changed.remembered) {
        setOfferRemember(true, changed.connection.attachmentId)
      }
      if (action !== 'refresh' || changed.connection.attemptId !== attemptId || changed.connection.state !== state) {
        updateInteraction({ verification: undefined })
      }
      onChange(changed)
    } catch (cause) {
      if (signal.aborted) return
      const conflict = cause instanceof ActionResultError && cause.failure.status === 409
      // The reference is sent on its own below, so the text keeps only the kind of failure and its message.
      const summary = failureText.describe(cause, t('serviceFallback'))
      let message = summary.detail ?? summary.title ?? t('serviceFallback')
      const uncertainDelivery = operation === 'send-code' && (conflict || !(cause instanceof ActionResultError))
      if (phoneCode && conflict) {
        message = tc('codeMismatch')
      }
      if ((action === 'verify' || action === 'request-code') && conflict) {
        // The attempt may have expired while the user was reading the phone.
        const current = await sendBff<ExternalDevice>(path, { action: 'refresh' }, 'POST', signal).catch(
          () => undefined
        )
        if (signal.aborted) return
        if (current) {
          onChange(current)
          if (current.connection.state !== state || current.connection.attemptId !== attemptId) return
        }
      }
      if (phoneCode && conflict) codeInput.current?.select()
      if (uncertainDelivery) setDelivery('unconfirmed')
      else if (phoneCode) setCodeError(message)
      else {
        const reference = cause instanceof ActionResultError ? cause.failure.requestId : undefined
        // A connection that failed stays on the page, and the dialog that forgets the device shows its own failure.
        if (operation === 'connect' || operation === 'forget')
          updateInteraction({ failedAction: operation, error: message, requestId: reference })
        else toast({ title: tc('actionFailedTitle'), description: message, requestId: reference, variant: 'danger' })
      }
    } finally {
      busy.current = false
      if (!signal.aborted) updateInteraction({ pending: undefined })
    }
  }
  const sendCode = useEffectEvent(() => {
    if (busy.current || sentForAttempt.current === attemptId) return
    sentForAttempt.current = attemptId
    if (document.activeElement === document.body) codeInput.current?.focus()
    void run('request-code')
  })
  useEffect(() => {
    if (phoneVerification && !pending) sendCode()
  }, [phoneVerification, attemptId, pending])

  const submitCompletedCode = useEffectEvent(() => {
    if (busy.current || submittedCode.current === code) return
    submittedCode.current = code
    void run('verify', 'phone_code', code)
  })
  useEffect(() => {
    if (phoneVerification && !pending && /^\d{6}$/.test(code)) submitCompletedCode()
  }, [phoneVerification, pending, code])
  let codeStatus = ''
  if (pending === 'verify') codeStatus = tc('codeStatus.verifying')
  else if (pending === 'send-code') codeStatus = tc('codeStatus.sending')
  else if (delivery === 'unconfirmed') codeStatus = tc('codeStatus.unconfirmed')
  else if (delivery === 'sent') codeStatus = tc('codeStatus.sent')
  const button = (action: string, label: string, proof?: ExternalDeviceVerificationProof, primary = false) => (
    <MutationButton
      type='button'
      variant={primary ? 'primary' : 'outline'}
      pending={pending === action}
      pendingLabel={tc('working')}
      disabled={Boolean(pending)}
      onClick={() => void run(action, proof)}
    >
      {label}
    </MutationButton>
  )
  const deviceActions = (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type='button'
          variant='secondary'
          size='icon-md'
          aria-label={tc('actions')}
          title={tc('actions')}
          disabled={Boolean(pending)}
        >
          <IconDots aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align='end'>
        {!ready && canCheck ? (
          <DropdownMenuItem onSelect={() => void run('refresh')}>{tc('checkConnection')}</DropdownMenuItem>
        ) : null}
        {!ready && state !== 'disconnected' ? (
          <DropdownMenuItem onSelect={() => void run('disconnect')}>
            {attemptId && !ready && state !== 'offline' ? tc('cancelConnection') : tc('disconnect')}
          </DropdownMenuItem>
        ) : null}
        {ready && canRemember && !device.remembered ? (
          <DropdownMenuItem onSelect={() => setOfferRemember(true)}>{tc('rememberDevice')}</DropdownMenuItem>
        ) : null}
        {device.remembered ? (
          <DropdownMenuItem onSelect={() => void run('forget-trust')}>{tc('stopRemembering')}</DropdownMenuItem>
        ) : null}
        {(!ready && (canCheck || state !== 'disconnected')) || (ready && canRemember) || device.remembered ? (
          <DropdownMenuSeparator />
        ) : null}
        <DropdownMenuItem
          className='text-danger'
          onSelect={() => updateInteraction({ error: undefined, forgetting: true })}
        >
          {tc('forgetDevice')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
  const connectionError = !forgetting && !pending && (error || (enabled && connectionFailed)) && (
    <Notice
      tone='danger'
      live='assertive'
      title={tc('connectFailedTitle')}
      description={error ?? recovery}
      requestId={requestId}
    />
  )
  const workflowConnect =
    canAllowWorkflows && device.remembered ? (
      <FormField
        layout='horizontal'
        surface='band'
        label={t('workflowConnect.label')}
        description={t('workflowConnect.description')}
      >
        <MutationSwitch
          feedback='before'
          checked={device.unattendedConnect}
          pending={pending === 'unattended-connect'}
          disabled={Boolean(pending)}
          onCheckedChange={() => void run('unattended-connect')}
        />
      </FormField>
    ) : null
  const openViewer =
    enabled && canOpen && attachmentId && attachmentId !== viewerAttachmentId ? (
      <Button asChild>
        <Link
          prefetch={false}
          href={externalDeviceViewerHref(device.id, attachmentId)}
        >
          {tc('openLiveScreen')}
        </Link>
      </Button>
    ) : null
  return (
    <section
      aria-label={t('setup.label')}
      className={styles.setup}
    >
      {ready ? (
        <div className='grid gap-3'>
          <Notice
            tone={enabled ? 'success' : 'warning'}
            title={enabled ? title : tc('unavailableTitle')}
            description={enabled ? help : undefined}
            actions={
              <>
                {openViewer}
                {canCheck && button('refresh', tc('checkConnection'))}
                <DeviceDisconnectButton
                  disabled={Boolean(pending)}
                  fallback={button('disconnect', tc('disconnect'))}
                />
                {deviceActions}
              </>
            }
          />
          {connectionError}
          {workflowConnect}
        </div>
      ) : (
        <ConnectionSetupStage step={step}>
          <div>
            <div className='flex items-start justify-between gap-3'>
              <h2
                className={styles.title}
                aria-live='polite'
              >
                {title}
              </h2>
              {deviceActions}
            </div>
            {(!connectionFailed || !canOpen || !enabled || newEndpoint !== undefined) && (
              <p className={styles.help}>{enabled ? help : tc('unavailable')}</p>
            )}
          </div>
          {connectionError}
          {phoneVerification ? (
            <form
              className={styles.codeForm}
              onSubmit={event => {
                event.preventDefault()
                if (codeError && /^\d{6}$/.test(code)) void run('verify', 'phone_code', code)
              }}
            >
              <FormField
                label={tc('codeLabel')}
                description={tc('codeDescription')}
                error={codeError}
                layout='vertical'
              >
                <VerificationCodeInput
                  ref={codeInput}
                  value={code}
                  readOnly={pending === 'verify'}
                  onCodeChange={next => {
                    if (next === code) return
                    submittedCode.current = null
                    setCode(next)
                    setCodeError(undefined)
                  }}
                />
              </FormField>
              <div className={styles.codeFeedback}>
                <span
                  role='status'
                  className='text-sm text-foreground-muted'
                >
                  {codeStatus}
                </span>
                {codeError && (
                  <Button
                    type='submit'
                    variant='outline'
                    disabled={Boolean(pending)}
                  >
                    {tc('tryAgain')}
                  </Button>
                )}
                <Button
                  type='button'
                  variant='ghost'
                  size='sm'
                  disabled={Boolean(pending)}
                  onClick={() => void run('verify', 'phone_code')}
                >
                  {tc('resendCode')}
                </Button>
              </div>
            </form>
          ) : null}
          {disconnected ? workflowConnect : null}
          {enabled && canOpen && disconnected && (
            <form
              className={styles.endpointForm}
              onSubmit={event => {
                event.preventDefault()
                if (!pending && (newEndpoint === undefined || isExternalAdbTcpEndpoint(newEndpoint.trim())))
                  void run('connect')
              }}
            >
              {newEndpoint !== undefined && (
                <FormField
                  label={tc('newAddressLabel')}
                  layout='vertical'
                >
                  <Input
                    placeholder='192.168.1.20:38115'
                    value={newEndpoint}
                    disabled={Boolean(pending)}
                    onChange={event => setNewEndpoint(event.target.value)}
                  />
                </FormField>
              )}
              <div className={styles.actions}>
                <MutationButton
                  type='submit'
                  pending={pending === 'connect'}
                  pendingLabel={tc('connecting')}
                  disabled={
                    Boolean(pending) || (newEndpoint !== undefined && !isExternalAdbTcpEndpoint(newEndpoint.trim()))
                  }
                >
                  {connectionFailed ? tc('retryConnection') : tc('connect')}
                </MutationButton>
                {device.transport === 'tcp' && canEnroll && (
                  <Button
                    type='button'
                    variant='ghost'
                    disabled={Boolean(pending)}
                    onClick={() => setNewEndpoint(newEndpoint === undefined ? '' : undefined)}
                  >
                    {newEndpoint === undefined ? tc('useNewAddress') : tc('useSavedAddress')}
                  </Button>
                )}
              </div>
            </form>
          )}
          <div className={styles.actions}>
            {canEnroll && enabled && verifying && device.transport === 'usb'
              ? button('verify', tc('verifyUsb'), 'physical', true)
              : null}
            {enabled && canEnroll && state === 'awaiting_android_approval' && attemptId && !verification?.fingerprint
              ? button('instructions', tc('showVerificationDetails'))
              : null}
            {enabled && attemptId && !disconnected && !verifying && !ready && (canEnroll || canConnect)
              ? button('refresh', tc('checkConnection'), undefined, true)
              : null}
          </div>
          {enabled && canEnroll && state === 'awaiting_android_approval' && verification?.fingerprint ? (
            <p className='break-all text-sm'>
              {tc.rich('compareFingerprint', {
                fingerprint: verification.fingerprint,
                code: chunks => <code>{chunks}</code>
              })}
            </p>
          ) : null}
          {phoneVerification ? (
            <details className='text-sm'>
              <summary className='w-fit cursor-pointer text-foreground-muted'>{tc('otherMethods')}</summary>
              <div className='mt-3 grid justify-items-start gap-3'>
                {!verification ? button('instructions', tc('showInstructions')) : null}
                {verification?.challenge ? (
                  <>
                    <p className='break-words'>
                      {tc.rich('vmChallenge', {
                        challenge: verification.challenge,
                        path: externalDeviceChallengePath,
                        code: chunks => <code>{chunks}</code>
                      })}
                    </p>
                    {button('verify', tc('verifyVmChallenge'), 'challenge')}
                  </>
                ) : null}
                {verification?.androidPromptObserved && verification.fingerprint ? (
                  <>
                    <p className='break-all'>
                      {tc.rich('comparePrompt', {
                        fingerprint: verification.fingerprint,
                        code: chunks => <code>{chunks}</code>
                      })}
                    </p>
                    {button('verify', tc('confirmPrompt'), 'android_prompt')}
                  </>
                ) : null}
              </div>
            </details>
          ) : null}
        </ConnectionSetupStage>
      )}
      {canRemember ? (
        <RememberDeviceDialog
          device={device}
          path={path}
          open={offerRemember && ready && !device.remembered}
          canAllowWorkflows={canAllowWorkflows}
          onOpenChange={open => setOfferRemember(open)}
          onRemembered={changed => {
            if (!changed.remembered)
              toast({
                title: tc('notRememberedTitle'),
                description: tc('notRememberedDescription'),
                variant: 'warning'
              })
            onChange(changed)
          }}
        />
      ) : null}
      <ConfirmMutationDialog
        title={tc('forget.title')}
        description={
          <RunAwareDescription machines={[{ kind: 'external', id: device.id }]}>
            {tc('forget.description', { name: device.name })}
          </RunAwareDescription>
        }
        confirmLabel={tc('forget.confirm')}
        open={Boolean(forgetting)}
        onOpenChange={open => updateInteraction({ forgetting: open, error: undefined, failedAction: undefined })}
        pending={pending === 'forget'}
        pendingLabel={tc('forget.pending')}
        error={error}
        onConfirm={() => void run('forget')}
      />
    </section>
  )
}
