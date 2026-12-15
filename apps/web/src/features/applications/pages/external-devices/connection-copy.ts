import type { ExternalDevice } from '@/shared/contracts/external-device'
import type { useTranslations } from 'next-intl'

export type ConnectionCopyTranslator = ReturnType<typeof useTranslations<'applications.externalDevices.copy'>>

const connectionHelpStates = ['connecting', 'awaiting_android_approval', 'awaiting_usb_replug'] as const

const isConnectionHelpState = (state: string): state is (typeof connectionHelpStates)[number] =>
  (connectionHelpStates as readonly string[]).includes(state)

/** Title, guidance and failure recovery text for the connection setup of an external device. */
export function connectionCopy(
  t: ConnectionCopyTranslator,
  {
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
  }
) {
  const { state, attachmentId, failure } = device.connection
  const ready = state === 'ready' && Boolean(attachmentId)
  const disconnected = state === 'disconnected' || state === 'offline'
  const verifying = state === 'awaiting_verification'
  const usb = device.transport === 'usb'
  const name = device.name
  let title = t('connectTitle', { name })
  let help = usb ? t('help.usb') : t('help.tcp')
  let recovery = usb ? t('recovery.usb') : t('recovery.tcp')
  if (failure && failure !== 'transport_unavailable') recovery = t(`failure.${failure}`)
  if (disconnected && editingEndpoint) help = t('help.newAddress')
  if (isConnectionHelpState(state)) {
    title = t(`${state}.title`)
    help = t(`${state}.help`)
  } else if (verifying) {
    title = usb ? t('verify.usbTitle') : t('verify.tcpTitle')
    help = usb ? t('verify.usbHelp') : t('verify.tcpHelp', { name })
  } else if (ready) {
    title = t('ready.title', { name })
    help = usb ? t('ready.usb') : t('ready.tcp')
    if (device.remembered)
      help = device.rememberedUntil
        ? t('ready.rememberedUntil', { verified: help, until: new Date(device.rememberedUntil) })
        : t('ready.remembered', { verified: help })
  }
  if ((verifying || state === 'awaiting_android_approval') && !canEnroll) help = t('needsEnroll')
  if ((ready || disconnected) && !canOpen) help = ownedByCurrentUser ? t('needsUse') : t('ownerOnly')
  return { title, help, recovery }
}
