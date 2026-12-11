'use client'

import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { externalDeviceChallengePath, isExternalAdbTcpEndpoint } from '@rebroid/android-application-core/android-device'
import { IconDots } from '@tabler/icons-react'
import { useQueryClient } from '@tanstack/react-query'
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
import { getDisplayErrorMessage } from '@/lib/error-utils'
import { sendBff } from '@/lib/http/bff'
import { ActionResultError } from '@/shared/actions/action-result'
import { externalDeviceBffPath } from '@/shared/contracts/external-device'
import { externalDeviceViewerHref } from '@/shared/model/applications/external-device-links'
import { ConnectionSetupStage } from './connection-setup-art'
import styles from './connection-setup.module.css'
import { DeviceDisconnectButton } from './device-disconnect'
import { RememberDeviceDialog } from './remember-device-dialog'
import { VerificationCodeInput } from './verification-code-input'
import type { ExternalDevice, ExternalVerificationInstructions } from '@/shared/contracts/external-device'
import type { ExternalDeviceVerificationProof } from '@rebroid/android-application-core/android-device'

const failureMessage = {
  verification_required: 'Connect again and verify the new connection.',
  attempt_expired: 'The connection expired. Connect again to continue.',
  broker_unavailable: 'The ADB broker is unavailable. Try again when the service is back.'
}

const connectionHelp = {
  connecting: 'Rebroid is looking for this device through the ADB broker.',
  awaiting_android_approval:
    'Compare the ADB host fingerprint with the debugging prompt on Android before approving, then select Check connection.',
  awaiting_usb_replug:
    'Unplug this phone, select Check connection, then plug it back into the same USB port and check again.'
} as const

type ExternalDeviceInteraction = {
  pending?: string
  error?: string
  failedAction?: string
  requestId?: string
  forgetting?: boolean
  verification?: ExternalVerificationInstructions
  rememberFailed?: boolean
}

// Attachments whose remember dialog is open in a mounted section. The device page remounts
// this section per attachment when it refreshes after verification, so the offer lives outside it.
const rememberOffers = new Set<string>()

const rememberedHelp = (device: ExternalDevice) => {
  if (!device.rememberedUntil) return 'Remembered: connecting skips verification until you stop remembering it.'
  const until = new Date(device.rememberedUntil).toLocaleDateString(undefined, { dateStyle: 'medium' })
  return `Remembered: connecting skips verification until ${until}.`
}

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
  const queryClient = useQueryClient()
  const [newEndpoint, setNewEndpoint] = useState<string>()
  const [delivery, setDelivery] = useState<'sent' | 'unconfirmed'>()
  const [code, setCode] = useState('')
  const [codeError, setCodeError] = useState<string>()
  const [offerRemember, setOfferRememberState] = useState(() =>
    Boolean(device.connection.attachmentId && rememberOffers.has(device.connection.attachmentId))
  )
  const setOfferRemember = (open: boolean, offeredAttachmentId = device.connection.attachmentId) => {
    if (offeredAttachmentId) {
      if (open) rememberOffers.add(offeredAttachmentId)
      else rememberOffers.delete(offeredAttachmentId)
    }
    setOfferRememberState(open)
  }
  const offeredAttachmentId = offerRemember ? device.connection.attachmentId : null
  useEffect(() => {
    if (!offeredAttachmentId) return
    rememberOffers.add(offeredAttachmentId)
    // A replacement for this section has already read the offer while rendering.
    return () => {
      rememberOffers.delete(offeredAttachmentId)
    }
  }, [offeredAttachmentId])
  const codeInput = useRef<HTMLInputElement>(null)
  const sentForAttempt = useRef<string | null>(null)
  const submittedCode = useRef<string | null>(null)
  const active = useRef(false)
  const busy = useRef(false)
  useEffect(() => {
    active.current = true
    return () => {
      active.current = false
    }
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
  let title = `Connect ${device.name}`
  let help =
    device.transport === 'usb'
      ? 'Plug the device into its registered USB port, then connect to it.'
      : 'Connect using the saved ADB address. Keep the device online while you verify it.'
  const connectionFailed = disconnected && (state === 'offline' || Boolean(failure) || failedAction === 'connect')
  let recovery =
    device.transport === 'usb'
      ? 'Check the USB cable and reconnect the device to its registered port.'
      : 'Check that ADB debugging is on and the device is reachable at its current address and port.'
  if (failure && failure !== 'transport_unavailable') recovery = failureMessage[failure]
  if (disconnected && newEndpoint !== undefined)
    help =
      'Enter the device’s current ADB address. On a wireless phone, find the IP address and port in Wireless debugging.'
  if (Object.hasOwn(connectionHelp, state)) {
    title = state === 'connecting' ? 'Connecting to your device' : 'Approve the connection on Android'
    if (state === 'awaiting_usb_replug') title = 'Reconnect the USB cable'
    help = connectionHelp[state as keyof typeof connectionHelp]
  } else if (verifying) {
    title = device.transport === 'usb' ? 'Verify your USB device' : 'Verify your phone'
    help =
      device.transport === 'usb'
        ? 'Confirm that this is the USB device you just connected or approved.'
        : `Look for “Rebroid device verification” in the Shell notifications on ${device.name}.`
  } else if (ready) {
    title = `${device.name} is connected`
    help = device.transport === 'usb' ? 'Verified over USB.' : 'Verified over TCP.'
    if (device.remembered) help = `${help} ${rememberedHelp(device)}`
  }
  if ((verifying || state === 'awaiting_android_approval') && !canEnroll)
    help = 'Ask an administrator with Enroll external devices permission to verify this connection.'
  if ((ready || disconnected) && !canOpen)
    help = ownedByCurrentUser
      ? 'Use external devices permission is required to connect and open the viewer.'
      : 'The device owner can connect and open the viewer.'
  const path = `${externalDeviceBffPath}/${encodeURIComponent(device.id)}`
  const canRemember = enabled && rememberDevices && canEnroll
  // Only the owner decides whether workflows may connect a remembered device without them.
  const canAllowWorkflows = canRemember && ownedByCurrentUser && canConnect
  const run = async (action: string, proof?: ExternalDeviceVerificationProof, phoneCode?: string) => {
    if (busy.current) return
    busy.current = true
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
      if (!active.current) return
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
      if (!active.current) return
      const conflict = cause instanceof ActionResultError && cause.failure.status === 409
      let message =
        cause instanceof ActionResultError
          ? cause.failure.message
          : getDisplayErrorMessage(cause, 'Try again when the device service is available.')
      const uncertainDelivery = operation === 'send-code' && (conflict || !(cause instanceof ActionResultError))
      if (phoneCode && conflict) {
        message = 'Verification did not complete. Check the six digits in the Shell notification and try again.'
      }
      if ((action === 'verify' || action === 'request-code') && conflict) {
        // The attempt may have expired while the user was reading the phone.
        const current = await sendBff<ExternalDevice>(path, { action: 'refresh' }).catch(() => undefined)
        if (!active.current) return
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
      if (active.current) updateInteraction({ pending: undefined })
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
