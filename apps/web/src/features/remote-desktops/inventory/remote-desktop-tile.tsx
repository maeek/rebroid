'use client'

import type { ReactNode } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuTrigger } from '@/components/ui/context-menu'
import { focusRingClassName } from '@/components/ui/surface'
import { cn } from '@/lib/utils'
import { remoteDesktopHref } from '@/shared/model/machines/remote-desktop'
import { useDeviceGalleryItemProps } from '@/shared/ui/app-icon/device-gallery'
import { DesktopFrame, desktopFrameRatio, DesktopFrameSlot } from '@/shared/ui/desktop-frame/desktop-frame'
import { deviceQuickActionClassName, deviceScreenProps, DeviceStage } from '@/shared/ui/device-frame/device-frame'
import { MachineIconGlyph } from '@/shared/ui/machine-icon/machine-icon'
import type { RemoteDesktopListItem } from './remote-desktop-inventory'
import type { Route } from 'next'

/** A remote desktop in the gallery: a monitor without a state, its name, how it is reached and when it was opened. */
export function RemoteDesktopTile({
  item,
  caption,
  opened,
  identifier,
  connect,
  inactive
}: {
  item: RemoteDesktopListItem
  caption: string
  opened: string
  identifier?: string
  /** Left out where the account cannot connect. */
  connect?: { href: Route; label: string; icon: ReactNode }
  /** Steps aside while other machines are being selected, since it cannot join a bulk action. */
  inactive: boolean
}) {
  const t = useTranslations('remoteDesktops')
  const tMachines = useTranslations('machines')
  const gallery = useDeviceGalleryItemProps()
  const screen = deviceScreenProps(desktopFrameRatio)
  const { name } = item
  const href = remoteDesktopHref(item.id)
  const detail = [caption, identifier].filter(Boolean).join(' · ')
  return (
    <li
      data-remote-desktop={item.id}
      inert={inactive || undefined}
      className={cn(
        'group/launcher relative min-w-0 rounded-panel transition-opacity duration-150',
        inactive && 'opacity-40'
      )}
      {...screen}
      {...gallery}
      // The gallery positions the tile; the screen shape stays with it.
      style={{ ...screen.style, ...gallery?.style }}
      ref={element => gallery?.ref(element)}
    >
      <ContextMenu>
        <ContextMenuTrigger asChild>
          <Link
            href={href}
            prefetch={false}
            tabIndex={inactive ? -1 : undefined}
            aria-label={
              identifier ? tMachines('tile.openWithId', { name, id: identifier }) : tMachines('tile.open', { name })
            }
            className={cn(focusRingClassName, 'block rounded-panel touch:select-none')}
          >
            <div className='flex w-full min-w-0 flex-col items-center px-1.5 pt-3 pb-2 text-center'>
              <DeviceStage>
                <DesktopFrame state='idle'>
                  <MachineIconGlyph
                    icon={null}
                    className='size-7'
                    stroke={1.5}
                  />
                </DesktopFrame>
              </DeviceStage>
              <span
                className='mt-2.5 line-clamp-2 w-full text-sm leading-5 font-medium [overflow-wrap:anywhere]'
                title={name}
              >
                {name}
              </span>
              <span
                className='block h-4 w-full truncate text-xs leading-4 text-foreground-muted'
                title={detail}
              >
                {detail}
              </span>
              <span className='block w-full truncate text-xs leading-4 text-foreground-muted'>{opened}</span>
            </div>
          </Link>
        </ContextMenuTrigger>
        <ContextMenuContent aria-label={tMachines('row.actionsFor', { name })}>
          <ContextMenuItem asChild>
            <Link
              href={href}
              prefetch={false}
            >
              {t('open')}
            </Link>
          </ContextMenuItem>
          {connect ? (
            <ContextMenuItem asChild>
              <Link
                href={connect.href}
                prefetch={false}
              >
                {connect.icon} {connect.label}
              </Link>
            </ContextMenuItem>
          ) : null}
        </ContextMenuContent>
      </ContextMenu>
      {connect ? (
        <div className='pointer-events-none absolute inset-x-1.5 top-3 opacity-0 transition-opacity group-hover/launcher:opacity-100 focus-within:opacity-100 motion-reduce:transition-none touch:hidden'>
          <DeviceStage>
            <DesktopFrameSlot>
              <Link
                href={connect.href}
                prefetch={false}
                aria-label={tMachines('tile.quickAction', { action: connect.label, name })}
                className={cn(focusRingClassName, deviceQuickActionClassName, 'pointer-events-auto translate-y-[150%]')}
              >
                {connect.icon}
                {connect.label}
              </Link>
            </DesktopFrameSlot>
          </DeviceStage>
        </div>
      ) : null}
    </li>
  )
}
