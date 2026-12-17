'use client'

import { useId } from 'react'
import { IconActivity, IconCheck, IconListCheck } from '@tabler/icons-react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuTrigger } from '@/components/ui/context-menu'
import { focusRingClassName } from '@/components/ui/surface'
import { cn } from '@/lib/utils'
import { type VirtualMachineListItem } from '@/shared/model/machines/machine-list-item'
import { virtualMachineState } from '@/shared/model/machines/virtual-machine-state'
import { useDeviceGalleryItemProps } from '@/shared/ui/app-icon/device-gallery'
import { DesktopFrame, desktopFrameRatio, DesktopFrameSlot } from '@/shared/ui/desktop-frame/desktop-frame'
import { deviceQuickActionClassName, DeviceStage, deviceScreenProps } from '@/shared/ui/device-frame/device-frame'
import { MachineIconGlyph } from '@/shared/ui/machine-icon/machine-icon'
import { useVirtualMachineStateText } from '@/shared/ui/machine-state/virtual-machine-state-badge'
import {
  availableVirtualMachineActions,
  useVirtualMachineActionLabels,
  virtualMachineActionIcons
} from '@/shared/ui/virtual-machine-actions/virtual-machine-actions'
import type { VirtualMachineLifecycleAction } from '@/shared/contracts/virtual-machines'
import type { VirtualMachineAbilities } from '@/shared/permissions/virtual-machines'

export type VirtualMachineSelection = { selected: boolean; onToggle: () => void }

/** The shape every virtual machine tile gives the gallery. */
export const virtualMachineTileRatio = desktopFrameRatio

/** A virtual machine in the gallery: a monitor, its name, its host, a quick action and the menu of the rest. */
export function VirtualMachineInventoryTile({
  item,
  abilities,
  busy,
  shuttingDown,
  identifier,
  selection,
  onAction,
  onSelect
}: {
  item: VirtualMachineListItem
  abilities: VirtualMachineAbilities
  /** A request for this machine is in flight. */
  busy: boolean
  /** A shutdown the machine accepted has yet to finish. */
  shuttingDown: boolean
  identifier?: string
  selection?: VirtualMachineSelection
  onAction: (action: VirtualMachineLifecycleAction) => void
  /** Starts selecting machines with this one chosen. */
  onSelect?: () => void
}) {
  const t = useTranslations('applications.devices.vm')
  const tileT = useTranslations('applications.devices.tile')
  const stateText = useVirtualMachineStateText()
  const actionLabel = useVirtualMachineActionLabels()
  const statusId = useId()
  const gallery = useDeviceGalleryItemProps()
  const screen = deviceScreenProps(desktopFrameRatio)
  const { machine, host } = item
  const state = virtualMachineState(machine, { inFlightShutdown: shuttingDown, stale: host?.stale ?? false })
  const status = stateText(state)
  const running = machine.state === 'running' || machine.state === 'blocked'
  const off = machine.state === 'shutoff' || machine.state === 'crashed'
  const actions = availableVirtualMachineActions(item, abilities)
  // Force off and reset lose guest data, so they stay in the menu, behind their confirmation.
  const quick =
    state.labelKey === 'shuttingDown'
      ? undefined
      : actions.find(action => action === 'start' || action === 'resume' || action === 'shutdown')
  const QuickIcon = quick ? virtualMachineActionIcons[quick] : null
  const hostName = host?.name ?? machine.hostId
  const caption = [hostName, identifier].filter(Boolean).join(' · ')
  const linkLabel = identifier
    ? tileT('openWithId', { name: item.name, id: identifier })
    : tileT('open', { name: item.name })
  let frameState: 'live' | 'idle' | 'off' = 'idle'
  if (running) frameState = 'live'
  else if (off) frameState = 'off'
  const body = (
    <div className='flex w-full min-w-0 flex-col items-center px-1.5 pt-3 pb-2 text-center'>
      <DeviceStage>
        <DesktopFrame
          state={frameState}
          status={{ label: status.text, tone: state.tone, title: status.text }}
        >
          {running ? (
            <IconActivity
              aria-hidden
              className='size-7'
              stroke={1.5}
            />
          ) : (
            <MachineIconGlyph
              icon={machine.icon}
              className='size-7'
              stroke={1.5}
            />
          )}
        </DesktopFrame>
      </DeviceStage>
      <span
        className='mt-2.5 line-clamp-2 w-full text-sm leading-5 font-medium [overflow-wrap:anywhere]'
        title={item.name}
      >
        {item.name}
      </span>
      <span
        className='block h-4 w-full truncate text-xs leading-4 text-foreground-muted'
        title={caption}
      >
        {caption}
      </span>
      <span
        id={statusId}
        className='sr-only'
      >
        {status.text}
      </span>
    </div>
  )
  const menuItems = (
    <>
      {actions.map(action => {
        const ActionIcon = virtualMachineActionIcons[action]
        return (
          <ContextMenuItem
            key={action}
            disabled={busy}
            onSelect={() => onAction(action)}
          >
            <ActionIcon aria-hidden /> {actionLabel(action)}
          </ContextMenuItem>
        )
      })}
      {onSelect ? (
        <ContextMenuItem onSelect={onSelect}>
          <IconListCheck aria-hidden /> {t('select')}
        </ContextMenuItem>
      ) : null}
    </>
  )
  let content = (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <Link
          href={item.href}
          prefetch={false}
          aria-label={linkLabel}
          aria-describedby={statusId}
          className={cn(focusRingClassName, 'block rounded-panel touch:select-none')}
        >
          {body}
        </Link>
      </ContextMenuTrigger>
      <ContextMenuContent aria-label={t('actionsFor', { name: item.name })}>
        <ContextMenuItem asChild>
          <Link
            href={item.href}
            prefetch={false}
          >
            {t('open')}
          </Link>
        </ContextMenuItem>
        {menuItems}
      </ContextMenuContent>
    </ContextMenu>
  )
  if (selection)
    content = (
      <button
        type='button'
        aria-label={t('selectNamed', { name: item.name, id: identifier ?? machine.uuid.slice(-8) })}
        aria-pressed={selection.selected}
        onClick={selection.onToggle}
        className={cn(focusRingClassName, 'block w-full rounded-panel hover:bg-foreground/5')}
      >
        <span
          aria-hidden='true'
          className='pointer-events-none absolute end-1 top-1 z-10'
        >
          <span
            className={cn(
              'flex size-4 items-center justify-center rounded-full border border-control-border-strong bg-control text-foreground-muted',
              selection.selected && 'border-primary bg-primary text-primary-foreground'
            )}
          >
            {selection.selected ? <IconCheck className='size-3' /> : null}
          </span>
        </span>
        {body}
      </button>
    )
  return (
    <li
      data-virtual-machine={item.id}
      className={cn('group/launcher relative min-w-0 rounded-panel', selection?.selected && 'bg-accent')}
      {...screen}
      {...gallery}
      // The gallery positions the tile; the screen shape stays with it.
      style={{ ...screen.style, ...gallery?.style }}
      ref={element => gallery?.ref(element)}
    >
      {content}
      {quick && !selection ? (
        <div className='pointer-events-none absolute inset-x-1.5 top-3 opacity-0 transition-opacity group-hover/launcher:opacity-100 focus-within:opacity-100 motion-reduce:transition-none touch:hidden'>
          <DeviceStage>
            <DesktopFrameSlot>
              <span className='pointer-events-auto translate-y-[150%]'>
                <Button
                  type='button'
                  variant='ghost'
                  size='sm'
                  disabled={busy}
                  aria-label={tileT('quickAction', { action: actionLabel(quick), name: item.name })}
                  className={cn(deviceQuickActionClassName, 'hover:text-white')}
                  onClick={() => onAction(quick)}
                >
                  {QuickIcon ? <QuickIcon aria-hidden /> : null}
                  {actionLabel(quick)}
                </Button>
              </span>
            </DesktopFrameSlot>
          </DeviceStage>
        </div>
      ) : null}
    </li>
  )
}
