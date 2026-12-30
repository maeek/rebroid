'use client'

import { useId, useState, type ReactNode } from 'react'
import { IconCheck, IconListCheck } from '@tabler/icons-react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { ContextMenu, ContextMenuTrigger } from '@/components/ui/context-menu'
import { focusRingClassName } from '@/components/ui/surface'
import { cn } from '@/lib/utils'
import { useBusyMachine } from '@/shared/model/workflows/busy-machines'
import { useActionsWait } from '@/shared/ui/actions-wait'
import { useDeviceGalleryItemProps } from '@/shared/ui/app-icon/device-gallery'
import { desktopFrameRatio, DesktopFrameSlot } from '@/shared/ui/desktop-frame/desktop-frame'
import { deviceQuickActionClassName, deviceScreenProps, DeviceStage } from '@/shared/ui/device-frame/device-frame'
import {
  withMachineActions,
  type MachineAction,
  type MachineActionGroup
} from '@/shared/ui/machine-actions/machine-action'
import { MachineContextMenu } from '@/shared/ui/machine-actions/machine-action-menus'
import { MachineCaption } from '@/shared/ui/machine-state/machine-caption'
import type { WorkflowMachineRef } from '@/shared/contracts/automation'
import type { MachineSelectionState } from '@/shared/model/machines/machine-inventory'
import type { Route } from 'next'

/** The shape every tile with a monitor gives the gallery. */
export const machineTileRatio = desktopFrameRatio

/**
 * A machine with a desktop in the gallery: its monitor, its name, what it is, its most used action over the monitor
 * and the menu of all of them. While machines are selected the tile is a toggle, or steps aside if it cannot join.
 */
export function MachineTile({
  id,
  name,
  href,
  identifier,
  monitor,
  caption,
  machine,
  badge,
  status,
  note,
  groups,
  quickAction,
  selection,
  onSelect
}: {
  id: string
  name: string
  href: Route
  /** Tells it apart from another machine with the same name. */
  identifier?: string
  monitor: ReactNode
  /** What it is, in a few words. */
  caption: string
  /** Marks it while a run uses it. Left out for a machine that no workflow can use. */
  machine?: WorkflowMachineRef
  /** Follows the caption, and describes the machine to assistive technology too. */
  badge?: ReactNode
  /** Its state in words. The monitor shows it as a light. */
  status?: string
  /** One more line below the caption. */
  note?: string
  groups: readonly MachineActionGroup[]
  quickAction?: MachineAction | null
  selection?: MachineSelectionState
  /** Starts selecting machines with this one chosen. Left out where it cannot be selected. */
  onSelect?: () => void
}) {
  const t = useTranslations('machines')
  const tActions = useTranslations('sharedUi.machineActions')
  const descriptionId = useId()
  const gallery = useDeviceGalleryItemProps()
  const screen = deviceScreenProps(machineTileRatio)
  /** The menu closes onto a link that Select replaces, so the toggle takes the focus. */
  const [focusToggle, setFocusToggle] = useState(false)
  const busy = useBusyMachine(machine)
  const excluded = selection === 'excluded'
  const toggle = excluded ? undefined : selection
  const detail = [caption, identifier].filter(Boolean).join(' · ')
  const body = (
    <div className='flex w-full min-w-0 flex-col items-center px-1.5 pt-3 pb-2 text-center'>
      {monitor}
      <span
        className='mt-2.5 line-clamp-2 w-full text-sm leading-5 font-medium [overflow-wrap:anywhere]'
        title={name}
      >
        {name}
      </span>
      <span className='flex h-4 w-full min-w-0 items-center justify-center gap-1.5'>
        <span
          id={`${descriptionId}-caption`}
          className='flex min-w-0'
        >
          <MachineCaption
            machine={machine}
            detail={detail}
          />
        </span>
        {badge ? (
          <span
            id={`${descriptionId}-badge`}
            className='flex shrink-0'
          >
            {badge}
          </span>
        ) : null}
      </span>
      {note ? <span className='block w-full truncate text-xs leading-4 text-foreground-muted'>{note}</span> : null}
      {status ? (
        <span
          id={`${descriptionId}-status`}
          className='sr-only'
        >
          {status}
        </span>
      ) : null}
    </div>
  )
  const select: MachineAction | undefined = onSelect && {
    id: 'select',
    label: tActions('select'),
    icon: IconListCheck,
    onSelect: () => {
      setFocusToggle(true)
      onSelect()
    }
  }
  const describedBy = [
    status && `${descriptionId}-status`,
    busy && `${descriptionId}-caption`,
    badge && `${descriptionId}-badge`
  ]
    .filter(Boolean)
    .join(' ')
  return (
    <li
      data-machine={id}
      inert={excluded || undefined}
      className={cn(
        'group/launcher relative min-w-0 rounded-panel transition-opacity duration-150',
        excluded && 'opacity-40',
        toggle?.selected && 'bg-accent'
      )}
      {...screen}
      {...gallery}
      // The gallery positions the tile; the screen shape stays with it.
      style={{ ...screen.style, ...gallery?.style }}
      ref={element => gallery?.ref(element)}
    >
      {toggle ? (
        <button
          type='button'
          aria-label={t('row.select', { name, id: identifier ?? id.slice(-8) })}
          aria-pressed={toggle.selected}
          ref={button => {
            if (focusToggle) button?.focus({ preventScroll: true })
          }}
          onFocus={() => setFocusToggle(false)}
          onClick={toggle.onToggle}
          className={cn(focusRingClassName, 'block w-full rounded-panel hover:bg-foreground/5')}
        >
          <span
            aria-hidden='true'
            className={cn(
              'pointer-events-none absolute end-1 top-1 z-10 flex size-4 items-center justify-center rounded-full border border-control-border-strong bg-control text-foreground-muted',
              toggle.selected && 'border-primary bg-primary text-primary-foreground'
            )}
          >
            {toggle.selected ? <IconCheck className='size-3' /> : null}
          </span>
          {body}
        </button>
      ) : (
        <ContextMenu>
          <ContextMenuTrigger asChild>
            <Link
              href={href}
              prefetch={false}
              aria-label={identifier ? t('tile.openWithId', { name, id: identifier }) : t('tile.open', { name })}
              aria-describedby={describedBy || undefined}
              className={cn(focusRingClassName, 'block rounded-panel touch:select-none')}
            >
              {body}
            </Link>
          </ContextMenuTrigger>
          <MachineContextMenu
            name={name}
            groups={withMachineActions(groups, 'edit', [select])}
          />
        </ContextMenu>
      )}
      {quickAction && !selection ? (
        <div className='pointer-events-none absolute inset-x-1.5 top-3 opacity-0 transition-opacity group-hover/launcher:opacity-100 focus-within:opacity-100 motion-reduce:transition-none touch:hidden'>
          <DeviceStage>
            <DesktopFrameSlot>
              <QuickAction
                action={quickAction}
                name={name}
              />
            </DesktopFrameSlot>
          </DeviceStage>
        </div>
      ) : null}
    </li>
  )
}

const QuickAction = ({ action, name }: { action: MachineAction; name: string }) => {
  const t = useTranslations('machines.tile')
  const waiting = useActionsWait()
  const { icon: Icon, label } = action
  const props = {
    'aria-label': t('quickAction', { action: label, name }),
    className: cn(focusRingClassName, deviceQuickActionClassName, 'pointer-events-auto translate-y-[150%]')
  }
  return action.href ? (
    <Link
      {...props}
      href={action.href}
      prefetch={false}
    >
      <Icon aria-hidden /> {label}
    </Link>
  ) : (
    <button
      {...props}
      type='button'
      disabled={action.disabled || waiting}
      onClick={action.onSelect}
    >
      <Icon aria-hidden /> {label}
    </button>
  )
}
