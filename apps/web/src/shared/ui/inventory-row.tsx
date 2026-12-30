import type { ReactNode } from 'react'
import { IconDotsVertical } from '@tabler/icons-react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { useActionsWait } from '@/shared/ui/actions-wait'
import { MachineActionsMenu } from '@/shared/ui/machine-actions/machine-action-menus'
import { MachineRunMark } from '@/shared/ui/machine-state/machine-run-mark'
import type { WorkflowMachineRef } from '@/shared/contracts/automation'
import type { MachineSelectionState } from '@/shared/model/machines/machine-inventory'
import type { MachineAction, MachineActionGroup } from '@/shared/ui/machine-actions/machine-action'
import type { Route } from 'next'

/** A machine in list view: icon, name, a line of facts, its state, its most used action and the menu of all of them. */
export function InventoryRow({
  leading,
  device,
  href,
  badge,
  facts,
  match,
  extra,
  status,
  machine,
  quickAction,
  groups = [],
  selection,
  selectionDisabled = false
}: {
  leading: ReactNode
  device: { id: string; name: string }
  href: Route
  badge?: ReactNode
  facts: string
  /** What the search matched when it was not the name. */
  match?: string | null
  /** More about the machine, between its facts and its state. */
  extra?: ReactNode
  status: ReactNode
  /** Marks it while a run uses it. Left out for a machine that no workflow can use. */
  machine?: WorkflowMachineRef
  quickAction?: MachineAction | null
  groups?: readonly MachineActionGroup[]
  selection?: MachineSelectionState
  selectionDisabled?: boolean
}) {
  const t = useTranslations('machines')
  return (
    <li className='flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 sm:flex-nowrap'>
      {selection && selection !== 'excluded' ? (
        <input
          aria-label={t('row.select', { name: device.name, id: device.id.slice(-8) })}
          type='checkbox'
          className='size-4 accent-primary'
          disabled={selectionDisabled}
          checked={selection.selected}
          onChange={selection.onToggle}
        />
      ) : null}
      {leading}
      <div className='min-w-40 flex-1'>
        <div className='flex min-w-0 items-center gap-1.5'>
          <Link
            href={href}
            prefetch={false}
            title={device.name}
            className='inline-block max-w-full truncate align-bottom font-medium text-foreground hover:underline'
          >
            {device.name}
          </Link>
          {badge}
        </div>
        <div
          className='truncate text-xs leading-5 text-foreground-muted'
          title={facts}
        >
          {facts}
          {' · '}
          <span className='font-mono'>{device.id.slice(-8)}</span>
        </div>
        {match && (
          <p
            className='truncate text-xs text-foreground-muted'
            title={match}
          >
            {match}
          </p>
        )}
      </div>
      {extra}
      {/* On a phone the state and actions drop under the name, in line with it. */}
      <div className='flex min-w-0 items-center gap-3 max-sm:basis-full max-sm:pl-12'>
        <span className='flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-xs text-foreground-muted max-sm:mr-auto'>
          <MachineRunMark
            machine={machine}
            linked
          />
          {status}
        </span>
        <div className='flex shrink-0 items-center gap-1'>
          {quickAction && !selection ? (
            <RowQuickAction
              action={quickAction}
              name={device.name}
            />
          ) : null}
          <MachineActionsMenu
            name={device.name}
            groups={groups}
            trigger={
              <Button
                size='icon-sm'
                variant='ghost'
                aria-label={t('row.actionsFor', { name: device.name })}
              >
                <IconDotsVertical aria-hidden />
              </Button>
            }
          />
        </div>
      </div>
    </li>
  )
}

const RowQuickAction = ({ action, name }: { action: MachineAction; name: string }) => {
  const t = useTranslations('machines.tile')
  const waiting = useActionsWait()
  const { icon: Icon, label } = action
  const props = {
    size: 'sm',
    variant: 'secondary',
    'aria-label': t('quickAction', { action: label, name })
  } as const
  return action.href ? (
    <Button
      {...props}
      asChild
    >
      <Link
        href={action.href}
        prefetch={false}
      >
        <Icon aria-hidden /> {label}
      </Link>
    </Button>
  ) : (
    <Button
      {...props}
      disabled={action.disabled || waiting}
      onClick={action.onSelect}
    >
      <Icon aria-hidden /> {label}
    </Button>
  )
}
