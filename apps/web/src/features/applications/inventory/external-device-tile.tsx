'use client'

import { useId, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { ContextMenu, ContextMenuTrigger } from '@/components/ui/context-menu'
import { focusRingClassName } from '@/components/ui/surface'
import { useInView } from '@/hooks/use-in-view'
import { sendBff } from '@/lib/http/bff'
import { cn } from '@/lib/utils'
import { externalDeviceBffPath, type ExternalDevice } from '@/shared/contracts/external-device'
import { externalDeviceHref } from '@/shared/model/applications/external-device-links'
import { rememberDeviceScreenRatio, useDeviceScreenRatio } from '@/shared/model/devices/device-screen-ratio'
import { useBusyMachine } from '@/shared/model/workflows/busy-machines'
import { useDeviceGalleryItemProps } from '@/shared/ui/app-icon/device-gallery'
import { DeviceScreenImage, type DeviceScreenPreview } from '@/shared/ui/app-icon/device-screen-image'
import { useExternalDeviceStateLabel } from '@/shared/ui/app-icon/use-app-status-label'
import {
  DeviceFrameSlot,
  deviceQuickActionClassName,
  DeviceStage,
  deviceScreenProps
} from '@/shared/ui/device-frame/device-frame'
import { ExternalDeviceFrame } from '@/shared/ui/device-frame/external-device-frame'
import { MachineContextMenu } from '@/shared/ui/machine-actions/machine-action-menus'
import { MachineCaption } from '@/shared/ui/machine-state/machine-caption'
import type { MachineAction, MachineActionGroup } from '@/shared/ui/machine-actions/machine-action'
import type { ScreenPreview } from '@rebroid/core/contracts/shared-answers'

const refreshIntervalMs = 60_000

/** The phone's screen, captured while its tile is near the viewport and refreshed every minute. */
function useExternalScreenPreview(device: ExternalDevice, attachmentId: string | null, visible: boolean) {
  const t = useTranslations('machines.tile')
  const [failed, setFailed] = useState<string>()
  const { data } = useQuery({
    queryKey: ['external-devices', 'preview', device.id, attachmentId],
    queryFn: ({ signal }) =>
      sendBff<ScreenPreview>(
        `${externalDeviceBffPath}/${encodeURIComponent(device.id)}`,
        { action: 'preview', attachmentId },
        'POST',
        signal
      ),
    enabled: visible && !!attachmentId,
    gcTime: 0,
    staleTime: refreshIntervalMs,
    refetchInterval: refreshIntervalMs,
    retry: false
  })
  const src = data ? `data:image/webp;base64,${data.webpBase64}` : undefined
  if (!attachmentId || !src || failed === src) return undefined
  const preview: DeviceScreenPreview = {
    src,
    alt: t('screenOf', { name: device.name }),
    onLoad: (width, height) => rememberDeviceScreenRatio(device.id, width, height),
    onError: () => setFailed(src)
  }
  return preview
}

/** An external device in the inventory: the same frame, name, detail line and menu as a virtual device. */
export function ExternalDeviceInventoryTile({
  device,
  canUse,
  canPreview,
  primaryAction,
  groups,
  inactive = false,
  identifier
}: {
  device: ExternalDevice
  canUse: boolean
  canPreview: boolean
  primaryAction?: MachineAction
  groups: readonly MachineActionGroup[]
  identifier?: string
  /** Steps aside while virtual devices are being selected, since external ones cannot join a bulk action. */
  inactive?: boolean
}) {
  const t = useTranslations('machines.tile')
  const typeName = useTranslations('machines.source')
  const stateLabel = useExternalDeviceStateLabel()
  const statusId = useId()
  const tile = useRef<HTMLLIElement>(null)
  const gallery = useDeviceGalleryItemProps()
  const state = device.connection.state
  const attachmentId = canUse && canPreview && state === 'ready' ? device.connection.attachmentId : null
  const visible = useInView(tile, !!attachmentId)
  const preview = useExternalScreenPreview(device, attachmentId, visible)
  const screen = deviceScreenProps(useDeviceScreenRatio(device.id, device.connection.displaySize ?? undefined))
  const detail = [typeName('external'), identifier].filter(Boolean).join(' · ')
  const machine = { kind: 'external', id: device.id } as const
  const busy = useBusyMachine(machine)
  const deviceHref = externalDeviceHref(device.id)
  // The tile itself already leads to the device's page.
  const quickHref = primaryAction?.href === deviceHref ? undefined : primaryAction?.href
  return (
    <li
      data-external-device={device.id}
      inert={inactive || undefined}
      className={cn(
        'group/launcher relative min-w-0 rounded-panel transition-opacity duration-150',
        inactive && 'opacity-40'
      )}
      {...screen}
      {...gallery}
      // The gallery positions the tile; the screen shape stays with it.
      style={{ ...screen.style, ...gallery?.style }}
      ref={element => {
        tile.current = element
        const release = gallery?.ref(element)
        return () => {
          tile.current = null
          release?.()
        }
      }}
    >
      <ContextMenu>
        <ContextMenuTrigger asChild>
          <Link
            href={deviceHref}
            prefetch={false}
            tabIndex={inactive ? -1 : undefined}
            aria-label={
              identifier ? t('openWithId', { name: device.name, id: identifier }) : t('open', { name: device.name })
            }
            aria-describedby={busy ? `${statusId} ${statusId}-caption` : statusId}
            className={cn(focusRingClassName, 'block rounded-panel touch:select-none')}
          >
            <div className='flex w-full min-w-0 flex-col items-center px-1.5 pt-3 pb-2 text-center'>
              <DeviceStage>
                <ExternalDeviceFrame
                  state={state}
                  media={preview ? <DeviceScreenImage preview={preview} /> : undefined}
                />
              </DeviceStage>
              <span
                className='mt-2.5 line-clamp-2 w-full text-sm leading-5 font-medium [overflow-wrap:anywhere]'
                title={device.name}
              >
                {device.name}
              </span>
              <span
                id={`${statusId}-caption`}
                className='flex h-4 w-full min-w-0 justify-center'
              >
                <MachineCaption
                  machine={machine}
                  detail={detail}
                />
              </span>
              <span
                id={statusId}
                className='sr-only'
              >
                {stateLabel(state)}
              </span>
            </div>
          </Link>
        </ContextMenuTrigger>
        <MachineContextMenu
          name={device.name}
          groups={groups}
        />
      </ContextMenu>
      {primaryAction && quickHref ? (
        <div className='pointer-events-none absolute inset-x-1.5 top-3 opacity-0 transition-opacity group-hover/launcher:opacity-100 focus-within:opacity-100 motion-reduce:transition-none touch:hidden'>
          <DeviceStage>
            <DeviceFrameSlot>
              <Link
                href={quickHref}
                prefetch={false}
                aria-label={t('quickAction', { action: primaryAction.label, name: device.name })}
                className={cn(focusRingClassName, deviceQuickActionClassName, 'pointer-events-auto translate-y-[150%]')}
              >
                {primaryAction.label}
              </Link>
            </DeviceFrameSlot>
          </DeviceStage>
        </div>
      ) : null}
    </li>
  )
}
