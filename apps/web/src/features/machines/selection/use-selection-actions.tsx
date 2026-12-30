'use client'

import { useState } from 'react'
import {
  IconChevronDown,
  IconDeselect,
  IconListCheck,
  IconPlayerPlayFilled,
  IconPlayerStopFilled,
  IconTrash,
  type Icon
} from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { useStopConfirmation } from '@/hooks/use-stop-confirmation'
import { RunAwareDescription } from '@/shared/ui/machine-state/machine-run-warning'
import type {
  BulkMachineAction,
  BulkMachineActionId,
  InventoryDevice,
  InventoryKind,
  InventorySelection
} from '@/shared/model/machines/machine-inventory'

const powerActions = ['start', 'stop', 'shutdown'] as const satisfies BulkMachineActionId[]
const actionIcons: Record<BulkMachineActionId, Icon> = {
  start: IconPlayerPlayFilled,
  stop: IconPlayerStopFilled,
  shutdown: IconPlayerStopFilled,
  delete: IconTrash
}

const targetsOf = (actions: readonly BulkMachineAction[]) => actions.flatMap(action => action.targets)
const namesOf = (targets: readonly { name: string }[]) => targets.map(({ name }) => name).join(', ')

/**
 * What can be done with everything selected on the Machines page. Each kind acts on its own machines, and one question
 * covers them all. The machines it worked for leave the selection, which ends with the last one.
 */
export const useSelectionActions = (
  kinds: readonly InventoryKind<InventoryDevice>[],
  selection: InventorySelection
) => {
  const t = useTranslations('machines.selection')
  const [asked, setAsked] = useState<Exclude<BulkMachineActionId, 'start'> | null>(null)
  /** What was confirmed. The machines themselves change while it runs. */
  const [running, setRunning] = useState<readonly BulkMachineAction[] | null>(null)

  const parts = kinds.flatMap(kind => kind.selection ?? [])
  const selectable = kinds.flatMap(kind => (kind.selection ? kind.rows.map(({ id }) => id) : []))
  const chosen = selectable.filter(id => selection.ids.has(id))
  const count = chosen.length
  const working = running !== null || parts.some(part => part.working)
  const offers = (id: BulkMachineActionId) => parts.flatMap(part => part.actions[id] ?? [])
  const applicable = (id: BulkMachineActionId) => offers(id).filter(action => action.targets.length > 0)

  const concerned = running ?? (asked ? applicable(asked) : [])
  const targets = targetsOf(concerned)
  const devices = asked === 'stop' ? targetsOf(concerned.filter(action => action.asksStopImpact)) : []
  const others = targets.filter(target => !devices.includes(target))
  const impact = useStopConfirmation(devices)

  const run = async (actions: readonly BulkMachineAction[]) => {
    if (working || actions.length === 0) return
    setRunning(actions)
    try {
      const done = await Promise.all(actions.map(action => action.run()))
      const left = chosen.filter(id => !done.some(ids => ids.has(id)))
      if (left.length > 0) selection.start(left)
      else selection.end()
    } finally {
      setRunning(null)
      setAsked(null)
    }
  }

  const actionItem = (id: BulkMachineActionId) => {
    if (offers(id).length === 0) return null
    const ActionIcon = actionIcons[id]
    const actions = applicable(id)
    return (
      <DropdownMenuItem
        key={id}
        variant={id === 'delete' ? 'danger' : 'default'}
        disabled={working || actions.length === 0}
        onSelect={() => {
          if (id === 'start') void run(actions)
          else setAsked(id)
        }}
      >
        <ActionIcon
          aria-hidden
          className='size-4'
        />
        {t(id, { count: targetsOf(actions).length })}
      </DropdownMenuItem>
    )
  }
  const menu = (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type='button'
          variant='outline'
          size='sm'
          disabled={working}
        >
          {t('actions')}
          <IconChevronDown
            aria-hidden
            className='size-3.5'
          />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent aria-label={t('menuLabel')}>
        {powerActions.map(actionItem)}
        {powerActions.some(id => offers(id).length > 0) && <DropdownMenuSeparator />}
        <DropdownMenuItem
          disabled={working || count === selectable.length}
          onSelect={() => selection.start(selectable)}
        >
          <IconListCheck
            aria-hidden
            className='size-4'
          />
          {t('selectAll')}
        </DropdownMenuItem>
        <DropdownMenuItem
          disabled={working || count === 0}
          onSelect={() => selection.start()}
        >
          <IconDeselect
            aria-hidden
            className='size-4'
          />
          {t('clearSelection')}
        </DropdownMenuItem>
        {offers('delete').length > 0 && <DropdownMenuSeparator />}
        {actionItem('delete')}
      </DropdownMenuContent>
    </DropdownMenu>
  )

  const question = asked ?? 'delete'
  const consequences = new Set(concerned.flatMap(action => action.consequence ?? []))
  const dialog = (
    <ConfirmMutationDialog
      open={asked !== null}
      title={t(`confirm.${question}.title`, { count: targets.length })}
      description={
        <RunAwareDescription machines={concerned.flatMap(action => action.machines ?? [])}>
          {[...(devices.length > 0 ? [impact.description] : []), ...consequences].join(' ')}
        </RunAwareDescription>
      }
      details={{
        label: t('confirm.machines'),
        content: [devices.length > 1 ? impact.details?.content : namesOf(devices), namesOf(others)]
          .filter(Boolean)
          .join(' · ')
      }}
      tone={question === 'delete' ? 'danger' : 'warning'}
      confirmLabel={t(`confirm.${question}.confirm`)}
      confirmDisabled={targets.length === 0 || (devices.length > 0 && impact.checking)}
      pending={running !== null}
      pendingLabel={t(`confirm.${question}.pending`)}
      onOpenChange={open => {
        if (!open) setAsked(null)
      }}
      onConfirm={() => void run(concerned)}
    />
  )
  return { menu, dialog, count, working, available: selectable.length > 0 }
}
