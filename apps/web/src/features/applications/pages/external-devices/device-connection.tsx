'use client'

import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { externalDeviceChallengePath, isExternalAdbTcpEndpoint } from '@rebroid/core/android/android-device'
import { IconDots } from '@tabler/icons-react'
import { skipToken, useQuery, useQueryClient } from '@tanstack/react-query'
import Link from 'next/link'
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
import { sendBff } from '@/lib/http/bff'
import { ActionResultError } from '@/shared/actions/action-result'
import { externalDeviceBffPath } from '@/shared/contracts/external-device'
import { externalDeviceViewerHref } from '@/shared/model/applications/external-device-links'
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
  rememberFailed?: boolean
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
  const [{ pending, error, failedAction, requestId, forgetting, verification, rememberFailed }, setInteraction] =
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
  const { title, help, recovery } = connectionCopy({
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
        updateInteraction({ rememberFailed: false })
        setOfferRemember(true, changed.connection.attachmentId)
      }
      if (action !== 'refresh' || changed.connection.attemptId !== attemptId || changed.connection.state !== state) {
        updateInteraction({ verification: undefined })
      }
      onChange(changed)
    } catch (cause) {
      if (signal.aborted) return
      const conflict = cause instanceof ActionResultError && cause.failure.status === 409
      let message =
        cause instanceof ActionResultError
          ? cause.failure.message
          : failureText.message(cause, 'Try again when the device service is available.')
      const uncertainDelivery = operation === 'send-code' && (conflict || !(cause instanceof ActionResultError))
      if (phoneCode && conflict) {
        message = 'Verification did not complete. Check the six digits in the Shell notification and try again.'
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
      else
        updateInteraction({
          failedAction: operation,
          error: message,
          requestId: cause instanceof ActionResultError ? cause.failure.requestId : undefined
        })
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
  if (pending === 'verify') codeStatus = 'Verifying code…'
  else if (pending === 'send-code') codeStatus = 'Sending code…'
  else if (delivery === 'unconfirmed') codeStatus = 'Delivery could not be confirmed. Enter the code if it arrived.'
  else if (delivery === 'sent') codeStatus = 'Notification sent.'
  const button = (action: string, label: string, proof?: ExternalDeviceVerificationProof, primary = false) => (
    <MutationButton
      type='button'
      variant={primary ? 'primary' : 'outline'}
      pending={pending === action}
      pendingLabel='Working…'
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
          aria-label='Device actions'
          title='Device actions'
          disabled={Boolean(pending)}
        >
          <IconDots aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align='end'>
        {!ready && canCheck ? (
          <DropdownMenuItem onSelect={() => void run('refresh')}>Check connection</DropdownMenuItem>
        ) : null}
        {!ready && state !== 'disconnected' ? (
          <DropdownMenuItem onSelect={() => void run('disconnect')}>
            {attemptId && !ready && state !== 'offline' ? 'Cancel connection' : 'Disconnect'}
          </DropdownMenuItem>
        ) : null}
        {ready && canRemember && !device.remembered ? (
          <DropdownMenuItem onSelect={() => setOfferRemember(true)}>Remember device…</DropdownMenuItem>
        ) : null}
        {device.remembered ? (
          <DropdownMenuItem onSelect={() => void run('forget-trust')}>Stop remembering</DropdownMenuItem>
        ) : null}
        {(!ready && (canCheck || state !== 'disconnected')) || (ready && canRemember) || device.remembered ? (
          <DropdownMenuSeparator />
        ) : null}
        <DropdownMenuItem
          className='text-danger'
          onSelect={() => updateInteraction({ error: undefined, forgetting: true })}
        >
          Forget device…
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
  const actionError = !forgetting && !pending && (error || (enabled && connectionFailed)) && (
    <Notice
      tone='danger'
      live='assertive'
      title={
        failedAction === 'connect' || (!error && connectionFailed)
          ? 'Could not connect to the device'
          : 'Device action failed'
      }
      description={error ?? recovery}
      requestId={requestId}
    />
  )
  const workflowConnect =
    canAllowWorkflows && device.remembered ? (
      <FormField
        layout='horizontal'
        surface='band'
        label='Let workflows connect it'
        description='Schedules, webhooks and shortcuts connect it while it is offline and disconnect it afterwards.'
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
          Open live screen
        </Link>
      </Button>
    ) : null
  return (
    <section
      aria-label='Device connection setup'
      className={styles.setup}
    >
      {ready ? (
        <div className='grid gap-3'>
          <Notice
            tone={enabled ? 'success' : 'warning'}
            title={enabled ? title : 'External device connections are unavailable'}
            description={enabled ? help : undefined}
            actions={
              <>
                {openViewer}
                {canCheck && button('refresh', 'Check connection')}
                <DeviceDisconnectButton
                  disabled={Boolean(pending)}
                  fallback={button('disconnect', 'Disconnect')}
                />
                {deviceActions}
              </>
            }
          />
          {actionError}
          {workflowConnect}
          {rememberFailed && !device.remembered ? (
            <Notice
              tone='warning'
              title='Device not remembered'
              description='Rebroid could not save its secret on the device. You will verify it again next time.'
            />
          ) : null}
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
              <p className={styles.help}>{enabled ? help : 'External device connections are unavailable.'}</p>
            )}
          </div>
          {actionError}
          {phoneVerification ? (
            <form
              className={styles.codeForm}
              onSubmit={event => {
                event.preventDefault()
                if (codeError && /^\d{6}$/.test(code)) void run('verify', 'phone_code', code)
              }}
            >
              <FormField
                label='Verification code'
                description='Enter or paste all six digits to verify automatically.'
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
                    Try again
                  </Button>
                )}
                <Button
                  type='button'
                  variant='ghost'
                  size='sm'
                  disabled={Boolean(pending)}
                  onClick={() => void run('verify', 'phone_code')}
                >
                  Resend code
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
                  label='Current IP address and connection port'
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
                  pendingLabel='Connecting…'
                  disabled={
                    Boolean(pending) || (newEndpoint !== undefined && !isExternalAdbTcpEndpoint(newEndpoint.trim()))
                  }
                >
                  {connectionFailed ? 'Retry connection' : 'Connect'}
                </MutationButton>
                {device.transport === 'tcp' && canEnroll && (
                  <Button
                    type='button'
                    variant='ghost'
                    disabled={Boolean(pending)}
                    onClick={() => setNewEndpoint(newEndpoint === undefined ? '' : undefined)}
                  >
                    {newEndpoint === undefined ? 'Use a new address or port' : 'Use saved address'}
                  </Button>
                )}
              </div>
            </form>
          )}
          <div className={styles.actions}>
            {canEnroll && enabled && verifying && device.transport === 'usb'
              ? button('verify', 'Verify USB device', 'physical', true)
              : null}
            {enabled && canEnroll && state === 'awaiting_android_approval' && attemptId && !verification?.fingerprint
              ? button('instructions', 'Show verification details')
              : null}
            {enabled && attemptId && !disconnected && !verifying && !ready && (canEnroll || canConnect)
              ? button('refresh', 'Check connection', undefined, true)
              : null}
          </div>
          {enabled && canEnroll && state === 'awaiting_android_approval' && verification?.fingerprint ? (
            <p className='break-all text-sm'>
              Compare this fingerprint with Android before approving: <code>{verification.fingerprint}</code>
            </p>
          ) : null}
          {phoneVerification ? (
            <details className='text-sm'>
              <summary className='w-fit cursor-pointer text-foreground-muted'>Other verification methods</summary>
              <div className='mt-3 grid justify-items-start gap-3'>
                {!verification ? button('instructions', 'Show VM or Android prompt instructions') : null}
                {verification?.challenge ? (
                  <>
                    <p className='break-words'>
                      From the VM console, write <code>{verification.challenge}</code> to{' '}
                      <code>{externalDeviceChallengePath}</code>.
                    </p>
                    {button('verify', 'Verify VM challenge', 'challenge')}
                  </>
                ) : null}
                {verification?.androidPromptObserved && verification.fingerprint ? (
                  <>
                    <p className='break-all'>
                      Compare this fingerprint with the Android debugging prompt:{' '}
                      <code>{verification.fingerprint}</code>
                    </p>
                    {button('verify', 'Confirm matching Android prompt', 'android_prompt')}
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
            updateInteraction({ rememberFailed: !changed.remembered })
            onChange(changed)
          }}
        />
      ) : null}
      <ConfirmMutationDialog
        title='Forget device'
        description={`Remove ${device.name} from Rebroid and end its connection.`}
        confirmLabel='Forget device'
        open={Boolean(forgetting)}
        onOpenChange={open => updateInteraction({ forgetting: open, error: undefined, failedAction: undefined })}
        pending={pending === 'forget'}
        pendingLabel='Forgetting…'
        error={error}
        onConfirm={() => void run('forget')}
      />
    </section>
  )
}
