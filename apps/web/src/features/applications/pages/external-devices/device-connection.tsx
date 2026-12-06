'use client'

import { useRef, useState } from 'react'
import { externalDeviceChallengePath, isExternalAdbTcpEndpoint } from '@rebroid/android-application-core/android-device'
import { IconDots } from '@tabler/icons-react'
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
import { Notice } from '@/components/ui/notice'
import { getDisplayErrorMessage } from '@/lib/error-utils'
import { sendBff } from '@/lib/http/bff'
import { ActionResultError } from '@/shared/actions/action-result'
import { externalDeviceBffPath } from '@/shared/contracts/external-device'
import { externalDeviceViewerHref } from '@/shared/model/applications/external-device-links'
import { ConnectionSetupStage } from './connection-setup-art'
import styles from './connection-setup.module.css'
import { DeviceDisconnectButton } from './device-disconnect'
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
}

export function ExternalDeviceConnection({
  device,
  enabled,
  canEnroll,
  canConnect,
  ownedByCurrentUser,
  viewerAttachmentId,
  onChange,
  onForget
}: {
  device: ExternalDevice
  enabled: boolean
  canEnroll: boolean
  canConnect: boolean
  ownedByCurrentUser: boolean
  viewerAttachmentId?: string | null
  onChange: (device: ExternalDevice) => void
  onForget: () => void
}) {
  const [newEndpoint, setNewEndpoint] = useState<string>()
  const [delivery, setDelivery] = useState<'sent' | 'unconfirmed'>()
  const [code, setCode] = useState('')
  const codeInput = useRef<HTMLInputElement>(null)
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
        : `On ${device.name}, open the “Rebroid device verification” notification from Shell. Enter its six digits.`
  } else if (ready) {
    title = `${device.name} is connected`
    help = device.transport === 'usb' ? 'Verified over USB.' : 'Verified over TCP.'
  }
  if ((verifying || state === 'awaiting_android_approval') && !canEnroll)
    help = 'Ask an administrator with Enroll external devices permission to verify this connection.'
  if ((ready || disconnected) && !canOpen)
    help = ownedByCurrentUser
      ? 'Use external devices permission is required to connect and open the viewer.'
      : 'The device owner can connect and open the viewer.'
  const path = `${externalDeviceBffPath}/${encodeURIComponent(device.id)}`
  const run = async (action: string, proof?: ExternalDeviceVerificationProof, phoneCode?: string) => {
    if (pending) return
    const operation = proof === 'phone_code' && !phoneCode ? 'send-code' : action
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
      const body =
        action === 'verify'
          ? { action, attemptId, proof, code: phoneCode }
          : { action, ...(action === 'connect' && newEndpoint !== undefined && { endpoint: newEndpoint.trim() }) }
      const changed = await sendBff<ExternalDevice>(path, body)
      if (action === 'connect') {
        if (changed.connection.state === 'offline' || changed.connection.state === 'disconnected') {
          updateInteraction({ failedAction: 'connect' })
        } else {
          setNewEndpoint(undefined)
        }
      }
      if (operation === 'send-code') setDelivery('sent')
      if (changed.connection.state === 'ready') setCode('')
      if (action !== 'refresh' || changed.connection.attemptId !== attemptId || changed.connection.state !== state) {
        updateInteraction({ verification: undefined })
      }
      onChange(changed)
    } catch (cause) {
      const conflict = cause instanceof ActionResultError && cause.failure.status === 409
      let message =
        cause instanceof ActionResultError
          ? cause.failure.message
          : getDisplayErrorMessage(cause, 'Try again when the device service is available.')
      const uncertainDelivery = operation === 'send-code' && (conflict || !(cause instanceof ActionResultError))
      if (phoneCode && conflict) {
        message = 'Verification did not complete. Check the six digits in the Shell notification and try again.'
      }
      if (action === 'verify' && conflict) {
        // The attempt may have expired while the user was reading the phone.
        const current = await sendBff<ExternalDevice>(path, { action: 'refresh' }).catch(() => undefined)
        if (current) {
          onChange(current)
          if (current.connection.state !== state || current.connection.attemptId !== attemptId) return
        }
      }
      if (uncertainDelivery) setDelivery('unconfirmed')
      else
        updateInteraction({
          failedAction: action,
          error: message,
          requestId: cause instanceof ActionResultError ? cause.failure.requestId : undefined
        })
    } finally {
      updateInteraction({ pending: undefined })
      if (operation === 'send-code') codeInput.current?.focus()
    }
  }
  const button = (action: string, label: string, proof?: ExternalDeviceVerificationProof, primary = false) => (
    <MutationButton
      type='button'
      variant={primary ? 'primary' : 'outline'}
      pending={pending === (proof === 'phone_code' ? 'send-code' : action)}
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
        {!ready && (canCheck || state !== 'disconnected') ? <DropdownMenuSeparator /> : null}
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
                if (!pending && /^\d{6}$/.test(code)) void run('verify', 'phone_code', code)
              }}
            >
              <FormField
                label='Code from the Rebroid notification'
                layout='vertical'
              >
                <VerificationCodeInput
                  ref={codeInput}
                  value={code}
                  onCodeChange={setCode}
                />
              </FormField>
              <div className={styles.actions}>
                <MutationButton
                  type='submit'
                  disabled={Boolean(pending) || !/^\d{6}$/.test(code)}
                  pending={pending === 'verify'}
                  pendingLabel='Verifying…'
                >
                  Verify phone
                </MutationButton>
                {button('verify', delivery ? 'Send code again' : 'Send code to phone', 'phone_code')}
              </div>
              {delivery ? (
                <span
                  role='status'
                  className='text-sm text-foreground-muted'
                >
                  {delivery === 'sent'
                    ? `Check the Shell notification on ${device.name}.`
                    : 'Delivery could not be confirmed. You can still enter the code if it arrived.'}
                </span>
              ) : null}
            </form>
          ) : null}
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
