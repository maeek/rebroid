import type { ComponentProps, MouseEvent, ReactNode } from 'react'
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from '@/components/ui/context-menu'
import { TableRow } from '@/components/ui/table'
import { cn } from '@/lib/utils'
import { DataGridRowMenuContext } from './data-grid-columns'
import { DataGridRowCells } from './data-grid-row-cells'
import { isNestedInteractiveTarget, isPlainClick, openTitleLink } from './data-grid-row-interactions'
import { handleRowKeyDown, isRowMoveKey, type RowKeyActions } from './data-grid-row-keys'
import type { DataGridRowActivation } from './data-grid'
import type { DataGridRow } from './data-grid-features'
import type { WindowedRow } from './data-grid-section-rows'
import type { RowSelectionGestures } from './use-row-selection-gestures'
import type { RowData } from '@tanstack/react-table'

/** Opens a row beside the list, in place of the page that its title links to. */
export type DataGridTableDetails = {
  openId?: string
  open: (id: string, options?: { focusPanel?: boolean }) => void
  close: () => void
}

/** A virtualized grid keeps the row that has the focus or an open menu in the document. */
export type DataGridRowPins = {
  onFocusChange: (rowId: string, focused: boolean) => void
  onMenuOpenChange: (rowId: string, open: boolean) => void
}

const rowClassName = cn(
  'border-b-0 transition-none hover:bg-foreground/4',
  '[clip-path:inset(0_round_var(--shape-control))]',
  'data-[state=selected]:bg-primary/8',
  'data-[state=selected]:hover:bg-primary/12 dark:data-[state=selected]:bg-primary/10',
  'oled:data-[state=selected]:bg-primary/12 oled:data-[state=selected]:hover:bg-primary/16',
  'aria-[current=true]:bg-primary/8 aria-[current=true]:hover:bg-primary/12 dark:aria-[current=true]:bg-primary/10',
  'oled:aria-[current=true]:bg-primary/12 oled:aria-[current=true]:hover:bg-primary/16'
)
const activatableClassName =
  'cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring'
const quietClassName = 'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring'

export const DataGridBodyRow = <TData extends RowData>({
  row,
  rowIndex,
  reorderId,
  windowedRow,
  settingsLayout,
  selected,
  gestures,
  rowActivation,
  details,
  menu,
  hasContextMenu,
  pins,
  keys,
  onContextMenuRow,
  onOpenSheet,
  cells
}: {
  row: DataGridRow<TData>
  rowIndex: number
  reorderId: string
  windowedRow?: WindowedRow
  settingsLayout: boolean
  selected: boolean
  gestures: RowSelectionGestures
  rowActivation?: DataGridRowActivation<TData>
  details?: DataGridTableDetails
  /** Nothing for a row without actions, which then has no menu button either. */
  menu: ReactNode
  /** Whether rows of this grid can have a menu. */
  hasContextMenu: boolean
  pins?: DataGridRowPins
  keys: Omit<RowKeyActions, 'open' | 'opensWithSpace'>
  onContextMenuRow: (row: DataGridRow<TData>) => void
  /** Opens the row's menu as a bottom sheet. */
  onOpenSheet: () => void
  cells: Omit<ComponentProps<typeof DataGridRowCells<TData>>, 'cells' | 'settingsLayout'>
}) => {
  // TanStack updates a row in place, so the compiler cannot tell when one changed.
  'use no memo'

  const { coarsePointer, touchSelection } = gestures

  const onClick = (event: MouseEvent<HTMLTableRowElement>) => {
    if (isNestedInteractiveTarget(event.target, event.currentTarget)) return
    if (gestures.takeLongPress()) {
      event.preventDefault()
      return
    }
    if (!details && !rowActivation) {
      openTitleLink(event)
      return
    }
    // A person who selects text or holds a key for a new tab does not mean to leave the list.
    if (!isPlainClick(event) || window.getSelection()?.toString()) return
    if (details) details.open(row.id)
    else rowActivation?.onActivate(row.original)
  }

  const onContextMenu = (event: MouseEvent<HTMLTableRowElement>) => {
    // A right-click selects the row so its menu can act on it; on touch the sheet opens without selecting.
    if (!coarsePointer) {
      onContextMenuRow(row)
      return
    }
    if (!menu) return
    // Touch: ⋯ opens the sheet; a long press selects where it can and opens the sheet where it can't.
    event.preventDefault()
    const fromMenu = event.target instanceof Element && event.target.closest('[data-row-menu-cell]')
    if (fromMenu || !touchSelection) onOpenSheet()
  }

  const openFromKeys = (element: HTMLTableRowElement) => {
    if (details) details.open(row.id, { focusPanel: true })
    else if (rowActivation) rowActivation.onActivate(row.original)
    else element.querySelector<HTMLElement>('[data-grid-title] a[href]')?.click()
  }

  const content = (
    <TableRow
      ref={windowedRow?.ref}
      role={settingsLayout ? 'row' : undefined}
      aria-rowindex={windowedRow?.ariaRowIndex}
      data-index={windowedRow?.index}
      data-grid-row-index={rowIndex}
      data-reorder-id={reorderId}
      data-row-actions-scope
      aria-label={rowActivation?.getLabel(row.original)}
      data-row-link={rowActivation ? undefined : ''}
      className={cn(rowClassName, rowActivation ? activatableClassName : quietClassName)}
      data-state={selected ? 'selected' : undefined}
      aria-current={[rowActivation?.activeId, details?.openId].includes(row.id) || undefined}
      // Every row takes focus for keyboard movement; only activatable rows are tab stops.
      tabIndex={rowActivation ? 0 : -1}
      onFocus={pins && (() => pins.onFocusChange(row.id, true))}
      onBlur={
        pins &&
        (event => {
          if (!event.currentTarget.contains(event.relatedTarget)) pins.onFocusChange(row.id, false)
        })
      }
      data-long-press={touchSelection ? '' : undefined}
      {...gestures.touchHandlers(row.id)}
      onClick={onClick}
      onKeyUp={event => {
        // The open details follow the row that an arrow key moved to, once the key is let go.
        if (!details?.openId || event.target !== event.currentTarget) return
        if (isRowMoveKey(event.key)) details.open(row.id)
      }}
      onContextMenu={onContextMenu}
      onKeyDown={event =>
        handleRowKeyDown(event, { ...keys, open: openFromKeys, opensWithSpace: Boolean(rowActivation) })
      }
    >
      <DataGridRowMenuContext value={Boolean(menu)}>
        <DataGridRowCells
          {...cells}
          cells={row.getVisibleCells()}
          settingsLayout={settingsLayout}
        />
      </DataGridRowMenuContext>
    </TableRow>
  )

  if (!hasContextMenu || coarsePointer) return content
  return (
    <ContextMenu
      disabled={!menu}
      onOpenChange={pins && (open => pins.onMenuOpenChange(row.id, open))}
    >
      <ContextMenuTrigger asChild>{content}</ContextMenuTrigger>
      <ContextMenuContent>{menu}</ContextMenuContent>
    </ContextMenu>
  )
}
