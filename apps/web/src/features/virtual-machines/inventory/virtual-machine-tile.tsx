'use client'

import { useId } from 'react'
import { IconCheck, IconListCheck } from '@tabler/icons-react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuTrigger } from '@/components/ui/context-menu'
import { focusRingClassName } from '@/components/ui/surface'
import { cn } from '@/lib/utils'
import { type VirtualMachineListItem } from '@/shared/model/machines/machine-list-item'
import { virtualMachineQuickAction } from '@/shared/model/machines/virtual-machine-power-actions'
import { virtualMachineState } from '@/shared/model/machines/virtual-machine-state'
import { useDeviceGalleryItemProps } from '@/shared/ui/app-icon/device-gallery'
import { VirtualMachineMonitor } from '@/shared/ui/app-icon/virtual-machine-monitor'
import { desktopFrameRatio, DesktopFrameSlot } from '@/shared/ui/desktop-frame/desktop-frame'
import { deviceQuickActionClassName, DeviceStage, deviceScreenProps } from '@/shared/ui/device-frame/device-frame'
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

/** A virtual machine in the gallery: a monitor, its name, its type, a quick action and the menu of the rest. */
export function VirtualMachineInventoryTile({
  item,
  abilities,
  isBlocked,
  shuttingDown,
  showScreen,
  showHost,
  identifier,
  selection,
  onAction,
  onSelect
}: {
  item: VirtualMachineListItem
  abilities: VirtualMachineAbilities
  /** Whether a request in flight keeps this action from running. */
  isBlocked: (action: VirtualMachineLifecycleAction) => boolean
  /** A shutdown the machine accepted has yet to finish. */
  shuttingDown: boolean
  /** Whether the monitor shows what the machine's screen shows. */
  showScreen: boolean
  /** Whether it says which host it runs on, which matters only with several. */
  showHost: boolean
  identifier?: string
  selection?: VirtualMachineSelection
  onAction: (action: VirtualMachineLifecycleAction) => void
  /** Starts selecting machines with this one chosen. */
  onSelect?: () => void
}) {
  const t = useTranslations('machines.vm')
  const typeName = useTranslations('machines.source')
  const tileT = useTranslations('machines.tile')
  const stateText = useVirtualMachineStateText()
  const actionLabel = useVirtualMachineActionLabels()
  const statusId = useId()
  const gallery = useDeviceGalleryItemProps()
  const screen = deviceScreenProps(desktopFrameRatio)
  const { machine, host } = item
  const state = virtualMachineState(machine, { inFlightShutdown: shuttingDown, stale: host?.stale ?? false })
  const status = stateText(state)
  const actions = availableVirtualMachineActions(item, abilities, { inFlightShutdown: shuttingDown })
  // Force off and reset lose guest data, so they stay in the menu, behind their confirmation.
  const quick = virtualMachineQuickAction(actions)
  const QuickIcon = quick ? virtualMachineActionIcons[quick] : null
  const caption = [typeName('vm'), showHost ? (host?.name ?? machine.hostId) : null, identifier]
    .filter(Boolean)
    .join(' · ')
  const linkLabel = identifier
    ? tileT('openWithId', { name: item.name, id: identifier })
    : tileT('open', { name: item.name })
  const body = (
    <div className='flex w-full min-w-0 flex-col items-center px-1.5 pt-3 pb-2 text-center'>
      <VirtualMachineMonitor
        state={machine.state}
        icon={machine.icon ?? machine.osIcon}
        statusText={status.text}
        tone={state.tone}
        screen={showScreen ? { hostId: machine.hostId, uuid: machine.uuid, name: item.name } : null}
        morph={machine}
      />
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
            disabled={isBlocked(action)}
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
              <button
                type='button'
                disabled={isBlocked(quick)}
                aria-label={tileT('quickAction', { action: actionLabel(quick), name: item.name })}
                className={cn(focusRingClassName, deviceQuickActionClassName, 'pointer-events-auto translate-y-[150%]')}
                onClick={() => onAction(quick)}
              >
                {QuickIcon ? <QuickIcon aria-hidden /> : null}
                {actionLabel(quick)}
              </button>
            </DesktopFrameSlot>
          </DeviceStage>
        </div>
      ) : null}
    </li>
  )
}
