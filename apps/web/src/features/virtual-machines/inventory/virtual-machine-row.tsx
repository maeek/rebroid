'use client'

import { IconDotsVertical } from '@tabler/icons-react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { type VirtualMachineListItem } from '@/shared/model/machines/machine-list-item'
import { isVirtualMachineRunning } from '@/shared/model/machines/virtual-machine-power-actions'
import { virtualMachineState } from '@/shared/model/machines/virtual-machine-state'
import { DataGridTags } from '@/shared/ui/data-grid/data-grid-cells'
import { MachineIconTile } from '@/shared/ui/machine-icon/machine-icon'
import { MachinePulse } from '@/shared/ui/machine-pulse/machine-pulse'
import { VirtualMachineStateBadge } from '@/shared/ui/machine-state/virtual-machine-state-badge'
import {
  availableVirtualMachineActions,
  useVirtualMachineActionLabels,
  virtualMachineActionIcons
} from '@/shared/ui/virtual-machine-actions/virtual-machine-actions'
import type { VirtualMachineSelection } from './virtual-machine-tile'
import type { VirtualMachineLifecycleAction } from '@/shared/contracts/virtual-machines'
import type { VirtualMachineAbilities } from '@/shared/permissions/virtual-machines'

/** A virtual machine in list view: icon, name, kind, host and owner, tags, state and its actions. */
export function VirtualMachineInventoryRow({
  item,
  abilities,
  isBlocked,
  shuttingDown,
  showOwner,
  selection,
  onAction
}: {
  item: VirtualMachineListItem
  abilities: VirtualMachineAbilities
  /** Whether a request in flight keeps this action from running. */
  isBlocked: (action: VirtualMachineLifecycleAction) => boolean
  shuttingDown: boolean
  /** Administrators see whose machine it is. */
  showOwner: boolean
  selection?: VirtualMachineSelection
  onAction: (action: VirtualMachineLifecycleAction) => void
}) {
  const t = useTranslations('machines.vm')
  const rowT = useTranslations('machines')
  const actionLabel = useVirtualMachineActionLabels()
  const { machine, host } = item
  const state = virtualMachineState(machine, { inFlightShutdown: shuttingDown, stale: host?.stale ?? false })
  const actions = availableVirtualMachineActions(item, abilities)
  const quick =
    state.labelKey === 'shuttingDown'
      ? undefined
      : actions.find(action => action === 'start' || action === 'resume' || action === 'shutdown')
  const QuickIcon = quick ? virtualMachineActionIcons[quick] : null
  const detail = [rowT('source.vm'), host?.name ?? machine.hostId, showOwner ? item.ownerDisplayName : null]
    .filter(Boolean)
    .join(' · ')
  return (
    <li
      data-virtual-machine={item.id}
      className='flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 sm:flex-nowrap'
    >
      {selection && (
        <input
          aria-label={t('selectNamed', { name: item.name, id: machine.uuid.slice(-8) })}
          type='checkbox'
          className='size-4 accent-primary'
          checked={selection.selected}
          onChange={selection.onToggle}
        />
      )}
      <MachineIconTile
        icon={machine.icon ?? machine.osIcon}
        compact
      />
      <div className='min-w-40 flex-1'>
        <Link
          href={item.href}
          prefetch={false}
          className='inline-block max-w-full truncate align-bottom font-medium text-foreground hover:underline'
        >
          {item.name}
        </Link>
        <div className='truncate text-xs leading-5 text-foreground-muted'>
          {detail}
          {' · '}
          <span className='font-mono'>{machine.uuid.slice(-8)}</span>
        </div>
      </div>
      {machine.tags.length > 0 && (
        <DataGridTags
          className='hidden max-w-48 sm:flex'
          items={machine.tags.map(tag => ({
            key: tag,
            label: tag,
            node: (
              <span className='block truncate rounded-control border border-surface-border/60 bg-surface-band/65 px-2 py-0.5 text-xs text-foreground-muted'>
                {tag}
              </span>
            )
          }))}
        />
      )}
      <div className='hidden shrink-0 items-center gap-5 lg:flex'>
        <MachinePulse
          hostId={machine.hostId}
          uuid={machine.uuid}
          running={isVirtualMachineRunning(machine.state)}
          metric='cpu'
        />
        <MachinePulse
          hostId={machine.hostId}
          uuid={machine.uuid}
          running={isVirtualMachineRunning(machine.state)}
          metric='memory'
        />
      </div>
      {/* On a phone the state and actions drop under the name, in line with it. */}
      <div className='flex min-w-0 items-center gap-2 max-sm:basis-full max-sm:pl-9'>
        <VirtualMachineStateBadge
          state={state}
          className='max-sm:mr-auto sm:shrink-0'
        />
        {quick && !selection ? (
          <Button
            size='sm'
            variant='secondary'
            disabled={isBlocked(quick)}
            aria-label={rowT('tile.quickAction', { action: actionLabel(quick), name: item.name })}
            onClick={() => onAction(quick)}
          >
            {QuickIcon ? <QuickIcon aria-hidden /> : null}
            {actionLabel(quick)}
          </Button>
        ) : null}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              size='icon-sm'
              variant='ghost'
              aria-label={t('actionsFor', { name: item.name })}
            >
              <IconDotsVertical />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align='end'>
            <DropdownMenuItem asChild>
              <Link
                href={item.href}
                prefetch={false}
              >
                {t('open')}
              </Link>
            </DropdownMenuItem>
            {actions.length > 0 ? <DropdownMenuSeparator /> : null}
            {actions.map(action => {
              const ActionIcon = virtualMachineActionIcons[action]
              return (
                <DropdownMenuItem
                  key={action}
                  disabled={isBlocked(action)}
                  onSelect={() => onAction(action)}
                >
                  <ActionIcon aria-hidden /> {actionLabel(action)}
                </DropdownMenuItem>
              )
            })}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </li>
  )
}
