import type { ReactNode } from 'react'
import { IconDeviceMobile, IconPlugConnectedX } from '@tabler/icons-react'
import { externalDeviceStatusLabel } from '@/shared/model/applications/external-device-links'
import { DeviceFrame, type DeviceFrameState, type DeviceFrameStatus } from './device-frame'
import type { ExternalDevice } from '@/shared/contracts/external-device'

type ConnectionState = ExternalDevice['connection']['state']

const frameStatus: Record<ConnectionState, DeviceFrameStatus> = {
  disconnected: { label: 'Disconnected', tone: 'warning' },
  connecting: { label: 'Connecting…', tone: 'info' },
  awaiting_android_approval: { label: 'Approve on phone', tone: 'info' },
  awaiting_usb_replug: { label: 'Replug USB', tone: 'warning' },
  awaiting_verification: { label: 'Verify', tone: 'info' },
  ready: { label: 'Connected', tone: 'success' },
  offline: { label: 'Offline', tone: 'warning' }
}

const transportLabel: Record<ExternalDevice['transport'], string> = { usb: 'USB', tcp: 'Wi-Fi' }

/** The muted line under an external device's name, such as "External · USB · R58M". */
export const externalDeviceDetail = (transport: ExternalDevice['transport'], identifier?: string) =>
  ['External', transportLabel[transport], identifier].filter(Boolean).join(' · ')

/** A phone connected over ADB: its connection state on the frame, and its screen when one is captured. */
export function ExternalDeviceFrame({ state, media }: { state: ConnectionState; media?: ReactNode }) {
  const offline = state === 'disconnected' || state === 'offline'
  let frameState: DeviceFrameState = 'idle'
  if (state === 'ready') frameState = 'live'
  else if (offline) frameState = 'off'
  const Icon = offline ? IconPlugConnectedX : IconDeviceMobile
  return (
    <DeviceFrame
      state={frameState}
      status={{ ...frameStatus[state], title: externalDeviceStatusLabel[state] }}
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
