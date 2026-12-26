'use client'

import { useId, type ReactNode } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuTrigger } from '@/components/ui/context-menu'
import { focusRingClassName } from '@/components/ui/surface'
import { cn } from '@/lib/utils'
import {
  containerWorkspaceCondition,
  containerWorkspaceHref,
  containerWorkspaceKeepsFiles,
  containerWorkspacesBffPath,
  containerWorkspaceTone
} from '@/shared/model/machines/container-workspace'
import { useDeviceGalleryItemProps } from '@/shared/ui/app-icon/device-gallery'
import { MachineScreen } from '@/shared/ui/app-icon/machine-screen'
import {
  DesktopFrame,
  desktopFrameRatio,
  DesktopFrameSlot,
  type DesktopFrameState
} from '@/shared/ui/desktop-frame/desktop-frame'
import { deviceQuickActionClassName, DeviceStage, deviceScreenProps } from '@/shared/ui/device-frame/device-frame'
import { WorkspaceGlyph } from '@/shared/ui/workspace-icon/workspace-icon'
import { EphemeralBadge } from '../ephemeral-badge'
import type { ContainerWorkspaceListItem } from './container-workspace-inventory'
import type { ContainerWorkspace } from '@/shared/contracts/container-workspaces'

/** The shape every container tile gives the gallery. */
export const containerWorkspaceTileRatio = desktopFrameRatio

const frameStates: Partial<Record<ContainerWorkspace['state'], DesktopFrameState>> = { running: 'live', stopped: 'off' }

/** A container workspace in the gallery: a monitor, its name, what it was made from and a quick action. */
export function ContainerWorkspaceTile({
  item,
  caption,
  identifier,
  quickAction,
  showScreen,
  inactive
}: {
  item: ContainerWorkspaceListItem
  caption: string
  identifier?: string
  /** What the account can do with it now, besides opening it. */
  quickAction?: { label: string; icon: ReactNode; disabled: boolean; onClick: () => void }
  /** Whether the account may see the screen, which then covers the icon while the container runs. */
  showScreen: boolean
  /** Steps aside while other machines are being selected, since a container cannot join a bulk action. */
  inactive: boolean
}) {
  const t = useTranslations('containerWorkspaces')
  const tMachines = useTranslations('machines')
  const statusId = useId()
  const gallery = useDeviceGalleryItemProps()
  const screen = deviceScreenProps(desktopFrameRatio)
  const { name, workspace } = item
  const keepsFiles = containerWorkspaceKeepsFiles(workspace)
  const condition = containerWorkspaceCondition(workspace)
  const status = t(`state.${condition}`)
  const href = containerWorkspaceHref(item.id)
  const detail = [caption, identifier].filter(Boolean).join(' · ')
  return (
    <li
      data-container-workspace={item.id}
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
            aria-describedby={keepsFiles ? statusId : `${statusId} ${statusId}-ephemeral`}
            className={cn(focusRingClassName, 'block rounded-panel touch:select-none')}
          >
            <div className='flex w-full min-w-0 flex-col items-center px-1.5 pt-3 pb-2 text-center'>
              <DeviceStage>
                <DesktopFrame
                  state={frameStates[workspace.state] ?? 'idle'}
                  status={{ label: status, tone: containerWorkspaceTone(condition) }}
                  media={
                    showScreen && workspace.state === 'running' ? (
                      <MachineScreen
                        name={name}
                        path={`${containerWorkspacesBffPath}/${encodeURIComponent(item.id)}/screenshot`}
                        queryKey={['container-screens', item.id]}
                      />
                    ) : undefined
                  }
                >
                  <WorkspaceGlyph
                    imageId={workspace.image.id}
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
              <span className='flex h-4 w-full min-w-0 items-center justify-center gap-1.5'>
                <span
                  className='truncate text-xs leading-4 text-foreground-muted'
                  title={detail}
                >
                  {detail}
                </span>
                {keepsFiles ? null : (
                  <EphemeralBadge
                    id={`${statusId}-ephemeral`}
                    className='px-1.5 py-0 text-3xs leading-4'
                  />
                )}
              </span>
              <span
                id={statusId}
                className='sr-only'
              >
                {status}
              </span>
            </div>
          </Link>
        </ContextMenuTrigger>
        <ContextMenuContent aria-label={tMachines('row.actionsFor', { name })}>
          <ContextMenuItem asChild>
            <Link
              href={href}
              prefetch={false}
            >
              {t('actions.open')}
            </Link>
          </ContextMenuItem>
          {quickAction ? (
            <ContextMenuItem
              disabled={quickAction.disabled}
              onSelect={quickAction.onClick}
            >
              {quickAction.icon} {quickAction.label}
            </ContextMenuItem>
          ) : null}
        </ContextMenuContent>
      </ContextMenu>
      {quickAction ? (
        <div className='pointer-events-none absolute inset-x-1.5 top-3 opacity-0 transition-opacity group-hover/launcher:opacity-100 focus-within:opacity-100 motion-reduce:transition-none touch:hidden'>
          <DeviceStage>
            <DesktopFrameSlot>
              <button
                type='button'
                disabled={quickAction.disabled}
                aria-label={tMachines('tile.quickAction', { action: quickAction.label, name })}
                className={cn(focusRingClassName, deviceQuickActionClassName, 'pointer-events-auto translate-y-[150%]')}
                onClick={quickAction.onClick}
              >
                {quickAction.icon}
                {quickAction.label}
              </button>
            </DesktopFrameSlot>
          </DeviceStage>
        </div>
      ) : null}
    </li>
  )
}
