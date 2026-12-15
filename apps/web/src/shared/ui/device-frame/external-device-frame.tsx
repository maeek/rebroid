import type { ReactNode } from 'react'
import { IconDeviceMobile, IconPlugConnectedX } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { useExternalDeviceStateLabel } from '@/shared/ui/app-icon/use-app-status-label'
import { DeviceFrame, type DeviceFrameState, type DeviceFrameStatus } from './device-frame'
import type { ExternalDevice } from '@/shared/contracts/external-device'

type ConnectionState = ExternalDevice['connection']['state']

const frameTone: Record<ConnectionState, DeviceFrameStatus['tone']> = {
  disconnected: 'warning',
  connecting: 'info',
  awaiting_android_approval: 'info',
  awaiting_usb_replug: 'warning',
  awaiting_verification: 'info',
  ready: 'success',
  offline: 'warning'
}

const transportLabel: Record<ExternalDevice['transport'], string> = { usb: 'USB', tcp: 'Wi-Fi' }

/**
 * The muted line under an external device's name, such as "External · USB · R58M". `externalLabel` is the
 * translated "External" (`sharedUi.externalDevice.external`); it defaults to English for callers not yet translated.
 */
export const externalDeviceDetail = (
  transport: ExternalDevice['transport'],
  identifier?: string,
  externalLabel = 'External'
) => [externalLabel, transportLabel[transport], identifier].filter(Boolean).join(' · ')

/** A phone connected over ADB: its connection state on the frame, and its screen when one is captured. */
export function ExternalDeviceFrame({ state, media }: { state: ConnectionState; media?: ReactNode }) {
  const t = useTranslations('sharedUi.externalDevice.state')
  const stateLabel = useExternalDeviceStateLabel()
  const offline = state === 'disconnected' || state === 'offline'
  let frameState: DeviceFrameState = 'idle'
  if (state === 'ready') frameState = 'live'
  else if (offline) frameState = 'off'
  const Icon = offline ? IconPlugConnectedX : IconDeviceMobile
  return (
    <DeviceFrame
      state={frameState}
      status={{ label: t(state), tone: frameTone[state], title: stateLabel(state) }}
      media={media}
    >
      <Icon
        aria-hidden
        className='size-6'
        stroke={1.5}
      />
    </DeviceFrame>
  )
}
