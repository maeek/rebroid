'use client'

import { createContext } from 'react'
import { ContextMenuItem } from '@/components/ui/context-menu'
import { MutationButton } from '@/components/ui/mutation-button'
import type { Icon } from '@tabler/icons-react'

/** One action on the selected rows. The selection bar and the menu of a selected row both show it. */
export type DataGridBulkAction = {
  id: string
  icon: Icon
  /** The name in the selection bar, which already counts the rows. */
  label: string
  /** The name in a row's menu, with the number of rows it works on. */
  menuLabel: string
  tone?: 'danger'
  /** Shows only the icon in the bar, for actions beside several others. */
  iconOnly?: boolean
  disabled?: boolean
  /** Why it cannot run for these rows. It disables the action. */
  disabledReason?: string | null
  /** A tooltip in the bar, such as which of the rows it leaves out. */
  hint?: string
  pending?: boolean
  pendingLabel?: string
  onSelect: () => void
}

export const noBulkActions: readonly DataGridBulkAction[] = []

/** The bulk actions of the workspace around a grid, for the menus of its selected rows. */
export const DataGridBulkActionsContext = createContext(noBulkActions)

export const DataGridBulkButtons = ({ actions }: { actions: readonly DataGridBulkAction[] }) =>
  actions.map(action => (
    <MutationButton
      key={action.id}
      type='button'
      size={action.iconOnly ? 'icon-sm' : 'sm'}
      aria-label={action.iconOnly ? action.label : undefined}
      variant={action.tone === 'danger' ? 'danger-ghost' : 'ghost'}
      animate={action.pendingLabel !== undefined}
      disabled={action.disabled || Boolean(action.disabledReason)}
      pending={action.pending}
      pendingLabel={action.pendingLabel}
      title={action.disabledReason ?? action.hint ?? (action.iconOnly ? action.label : undefined)}
      onClick={() => action.onSelect()}
    >
      <action.icon className='size-4' />
      {action.iconOnly ? null : action.label}
    </MutationButton>
  ))

export const DataGridBulkMenuItems = ({ actions }: { actions: readonly DataGridBulkAction[] }) =>
  actions.map(action => (
    <ContextMenuItem
      key={action.id}
      variant={action.tone}
      disabled={action.disabled || action.pending}
      disabledReason={action.disabledReason}
      onSelect={() => action.onSelect()}
    >
      <action.icon className='size-4' />
      {action.menuLabel}
    </ContextMenuItem>
  ))
