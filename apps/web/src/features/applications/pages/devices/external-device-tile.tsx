'use client'

import { useId, useRef, useState } from 'react'
import { IconDeviceMobile, IconPlugConnectedX } from '@tabler/icons-react'
import { useQuery } from '@tanstack/react-query'
import Link from 'next/link'
import { focusRingClassName } from '@/components/ui/surface'
import { useInView } from '@/hooks/use-in-view'
import { sendBff } from '@/lib/http/bff'
import { cn } from '@/lib/utils'
import {
  externalDeviceBffPath,
  type ExternalDevice,
  type ExternalDeviceScreenshot
} from '@/shared/contracts/external-device'
import { externalDeviceHref, externalDeviceStatusLabel } from '@/shared/model/applications/external-device-links'
import { rememberDeviceScreenRatio, useDeviceScreenRatio } from '@/shared/model/devices/device-screen-ratio'
import { DeviceScreenImage, type DeviceScreenPreview } from '@/shared/ui/app-icon/app-gallery-tile'
import {
  DeviceFrame,
  DeviceFrameSlot,
  deviceQuickActionClassName,
  DeviceStage,
  deviceScreenProps,
  type DeviceFrameState,
  type DeviceFrameStatus
} from '@/shared/ui/device-frame/device-frame'

const frameStatus: Record<ExternalDevice['connection']['state'], DeviceFrameStatus> = {
  disconnected: { label: 'Disconnected', tone: 'warning' },
  connecting: { label: 'Connecting…', tone: 'info' },
  awaiting_android_approval: { label: 'Approve on phone', tone: 'info' },
  awaiting_usb_replug: { label: 'Replug USB', tone: 'warning' },
  awaiting_verification: { label: 'Verify', tone: 'info' },
  ready: { label: 'Connected', tone: 'success' },
  offline: { label: 'Offline', tone: 'warning' }
}

const transportLabel: Record<ExternalDevice['transport'], string> = { usb: 'USB', tcp: 'Wi-Fi' }
const refreshIntervalMs = 60_000

/** The phone's screen, captured while its tile is near the viewport and refreshed every minute. */
function useExternalScreenPreview(device: ExternalDevice, attachmentId: string | null, visible: boolean) {
  const [failed, setFailed] = useState<string>()
  const { data } = useQuery({
    queryKey: ['external-devices', 'screenshot', device.id, attachmentId],
    queryFn: ({ signal }) =>
      sendBff<ExternalDeviceScreenshot>(
        `${externalDeviceBffPath}/${encodeURIComponent(device.id)}`,
        { action: 'screenshot', attachmentId },
        'POST',
        signal
      ),
    enabled: visible && !!attachmentId,
    gcTime: 0,
    staleTime: refreshIntervalMs,
    refetchInterval: refreshIntervalMs,
    retry: false
  })
  const src = data ? `data:image/png;base64,${data.pngBase64}` : undefined
  if (!attachmentId || !src || failed === src) return undefined
  const preview: DeviceScreenPreview = {
    src,
    alt: `Screen of ${device.name}`,
    onLoad: (width, height) => rememberDeviceScreenRatio(device.id, width, height),
    onError: () => setFailed(src)
  }
  return preview
}

/** An external device in the inventory: the same frame, name and detail line as a virtual device. */
export function ExternalDeviceInventoryTile({
  device,
  canUse,
  canPreview,
  primaryAction,
  identifier
}: {
  device: ExternalDevice
  canUse: boolean
  canPreview: boolean
  primaryAction?: { label: string; href: string }
  identifier?: string
}) {
  const statusId = useId()
  const tile = useRef<HTMLLIElement>(null)
  const state = device.connection.state
  const attachmentId = canUse && canPreview && state === 'ready' ? device.connection.attachmentId : null
  const visible = useInView(tile, !!attachmentId)
  const preview = useExternalScreenPreview(device, attachmentId, visible)
  const screen = deviceScreenProps(useDeviceScreenRatio(device.id, device.connection.displaySize ?? undefined))
  const offline = state === 'disconnected' || state === 'offline'
  let frameState: DeviceFrameState = 'idle'
  if (state === 'ready') frameState = 'live'
  else if (offline) frameState = 'off'
  const detail = [transportLabel[device.transport], identifier].filter(Boolean).join(' · ')
  const deviceHref = externalDeviceHref(device.id)
  const quickAction = primaryAction && primaryAction.href !== deviceHref ? primaryAction : undefined
  const Icon = offline ? IconPlugConnectedX : IconDeviceMobile
  return (
    <li
      ref={tile}
      data-external-device={device.id}
      className='group/launcher relative min-w-0 rounded-panel'
      {...screen}
    >
      <Link
        href={deviceHref}
        prefetch={false}
        aria-label={identifier ? `Open ${device.name} (${identifier})` : `Open ${device.name}`}
        aria-describedby={statusId}
        className={cn(focusRingClassName, 'block rounded-panel touch:select-none')}
      >
        <div className='flex w-full min-w-0 flex-col items-center px-1.5 pt-3 pb-2 text-center'>
          <DeviceStage>
            <DeviceFrame
              state={frameState}
              status={{ ...frameStatus[state], title: externalDeviceStatusLabel[state] }}
              media={preview ? <DeviceScreenImage preview={preview} /> : undefined}
            >
              <Icon
                aria-hidden
                className='size-6'
                stroke={1.5}
              />
            </DeviceFrame>
          </DeviceStage>
          <span
            className='mt-2.5 line-clamp-2 w-full text-sm leading-5 font-medium [overflow-wrap:anywhere]'
            title={device.name}
          >
            {device.name}
          </span>
          <span
            className='block h-4 w-full truncate text-xs leading-4 text-foreground-muted'
            title={detail}
          >
            {detail}
          </span>
          <span
            id={statusId}
            className='sr-only'
          >
            {externalDeviceStatusLabel[state]}
          </span>
        </div>
      </Link>
      {quickAction ? (
        <div className='pointer-events-none absolute inset-x-1.5 top-3 opacity-0 transition-opacity group-hover/launcher:opacity-100 focus-within:opacity-100 motion-reduce:transition-none [@media(hover:none)]:hidden'>
          <DeviceStage>
            <DeviceFrameSlot>
              <Link
                href={quickAction.href}
                prefetch={false}
                aria-label={`${quickAction.label} — ${device.name}`}
                className={cn(focusRingClassName, deviceQuickActionClassName, 'pointer-events-auto translate-y-[150%]')}
              >
                {quickAction.label.replace(/…$/, '')}
              </Link>
            </DeviceFrameSlot>
          </DeviceStage>
        </div>
      ) : null}
    </li>
  )
}
