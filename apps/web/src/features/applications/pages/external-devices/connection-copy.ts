import type { ExternalDevice } from '@/shared/contracts/external-device'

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

const rememberedHelp = (device: ExternalDevice) => {
  if (!device.rememberedUntil) return 'Remembered: connecting skips verification until you stop remembering it.'
  const until = new Date(device.rememberedUntil).toLocaleDateString(undefined, { dateStyle: 'medium' })
  return `Remembered: connecting skips verification until ${until}.`
}

/** Title, guidance and failure recovery text for the connection setup of an external device. */
export function connectionCopy({
  device,
  canEnroll,
  canOpen,
  ownedByCurrentUser,
  editingEndpoint
}: {
  device: ExternalDevice
  canEnroll: boolean
  canOpen: boolean
  ownedByCurrentUser: boolean
  editingEndpoint: boolean
}) {
  const { state, attachmentId, failure } = device.connection
  const ready = state === 'ready' && Boolean(attachmentId)
  const disconnected = state === 'disconnected' || state === 'offline'
  const verifying = state === 'awaiting_verification'
  const usb = device.transport === 'usb'
  let title = `Connect ${device.name}`
  let help = usb
    ? 'Plug the device into its registered USB port, then connect to it.'
    : 'Connect using the saved ADB address. Keep the device online while you verify it.'
  let recovery = usb
    ? 'Check the USB cable and reconnect the device to its registered port.'
    : 'Check that ADB debugging is on and the device is reachable at its current address and port.'
  if (failure && failure !== 'transport_unavailable') recovery = failureMessage[failure]
  if (disconnected && editingEndpoint)
    help =
      'Enter the device’s current ADB address. On a wireless phone, find the IP address and port in Wireless debugging.'
  if (Object.hasOwn(connectionHelp, state)) {
    title = state === 'connecting' ? 'Connecting to your device' : 'Approve the connection on Android'
    if (state === 'awaiting_usb_replug') title = 'Reconnect the USB cable'
    help = connectionHelp[state as keyof typeof connectionHelp]
  } else if (verifying) {
    title = usb ? 'Verify your USB device' : 'Verify your phone'
    help = usb
      ? 'Confirm that this is the USB device you just connected or approved.'
      : `Look for “Rebroid device verification” in the Shell notifications on ${device.name}.`
  } else if (ready) {
    title = `${device.name} is connected`
    help = usb ? 'Verified over USB.' : 'Verified over TCP.'
    if (device.remembered) help = `${help} ${rememberedHelp(device)}`
  }
  if ((verifying || state === 'awaiting_android_approval') && !canEnroll)
    help = 'Ask an administrator with Enroll external devices permission to verify this connection.'
  if ((ready || disconnected) && !canOpen)
    help = ownedByCurrentUser
      ? 'Use external devices permission is required to connect and open the viewer.'
      : 'The device owner can connect and open the viewer.'
  return { title, help, recovery }
}
