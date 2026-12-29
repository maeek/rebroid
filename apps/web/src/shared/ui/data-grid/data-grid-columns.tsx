import { createContext, use, type MouseEvent, type ReactNode, type RefObject } from 'react'
import { IconDotsVertical } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Checkbox } from '@/components/ui/checkbox'
import { RowActions, RowActionButton } from '@/components/ui/row-actions'
import { useSelectAll } from './use-select-all'
import type { DataGridSelectionState } from './data-grid'
import type { DataGridCellContext, DataGridColumnDef, DataGridHeaderContext, DataGridRow } from './data-grid-features'
import type { RowData, TableFeatures } from '@tanstack/react-table'

declare module '@tanstack/react-table' {
  interface TableMeta<in out TFeatures extends TableFeatures, in out TData extends RowData> {
    gridSelection?: {
      selection: DataGridSelectionState
      lastSelectedIdRef: RefObject<string | null>
      selectAllLabel?: string
    }
  }
}

/** Whether the row around a cell has a menu. A grid may offer nothing for some rows, such as built-in ones. */
export const DataGridRowMenuContext = createContext(true)

export const openContextMenuFromButton = (event: MouseEvent<HTMLButtonElement>) => {
  event.preventDefault()
  event.stopPropagation()
  // A keyboard click has no place of its own, so the menu opens at the button.
  const box = event.currentTarget.getBoundingClientRect()
  const at = event.detail === 0 ? { clientX: box.left, clientY: box.bottom } : event
  event.currentTarget.dispatchEvent(
    new MouseEvent('contextmenu', {
      bubbles: true,
      cancelable: true,
      clientX: at.clientX,
      clientY: at.clientY
    })
  )
}

const SelectionHeader = <TData extends RowData>({ table }: DataGridHeaderContext<TData, unknown>) => {
  'use no memo'

  const selectAll = useSelectAll({ table })
  if (!selectAll) return null
  return (
    <div className='flex min-h-5 items-center justify-center'>
      <Checkbox
        className='relative touch:after:absolute touch:after:-inset-3.5'
        checked={selectAll.checked}
        indeterminate={selectAll.indeterminate}
        disabled={selectAll.disabled}
        aria-label={selectAll.label}
        onCheckedChange={selectAll.onCheckedChange}
      />
    </div>
  )
}

const SelectionCell = <TData extends RowData>({ row, table }: DataGridCellContext<TData, unknown>) => {
  'use no memo'

  const t = useTranslations('sharedUi.dataGrid')
  const selectionMeta = table.options.meta?.gridSelection
  if (!selectionMeta) return null
  const { selection, lastSelectedIdRef } = selectionMeta
  const { id } = row
  if (selection.canSelectId?.(id) === false) return null
  const maxSelected = selection.maxSelected ?? Infinity
  const checked = selection.selectedIds.has(id)
  return (
    <div className='flex items-center justify-center'>
      <Checkbox
        className='relative touch:after:absolute touch:after:-inset-3.5'
        checked={checked}
        disabled={selection.disabled || (!checked && selection.selectedIds.size >= maxSelected)}
        aria-label={t('selectRow')}
        onClick={event => {
          // Rows only redraw when their own selection changes, so read the selection as it is now.
          const current = table.options.meta?.gridSelection?.selection ?? selection
          if (current.disabled) return
          const limit = current.maxSelected ?? Infinity
          const next = new Set(current.selectedIds)
          const rows = table.getRowModel().rows
          const anchor = event.shiftKey ? rows.findIndex(item => item.id === lastSelectedIdRef.current) : -1
          if (anchor !== -1) {
            const index = rows.indexOf(row)
            const start = Math.min(anchor, index)
            const end = Math.max(anchor, index)
            for (let position = start; position <= end; position += 1) {
              if (next.size >= limit) break
              const rangeRow = rows[position]
              if (current.canSelectId?.(rangeRow.id) !== false) next.add(rangeRow.id)
            }
          } else if (next.has(id)) {
            next.delete(id)
          } else if (next.size < limit) {
            next.add(id)
          }
          lastSelectedIdRef.current = row.id
          current.onSelectedIdsChange(next)
        }}
        onCheckedChange={() => undefined}
      />
    </div>
  )
}

export const selectionColumn = <TData extends RowData>(): DataGridColumnDef<TData> => ({
  id: '__select',
  enableHiding: false,
  enableSorting: false,
  size: 32,
  minSize: 32,
  maxSize: 32,
  enableResizing: false,
  header: SelectionHeader,
  cell: SelectionCell
})

export const loadingSelectionColumn = <TData extends RowData>(): DataGridColumnDef<TData> => ({
  id: '__select',
  enableHiding: false,
  enableSorting: false,
  size: 32,
  minSize: 32,
  maxSize: 32,
  enableResizing: false,
  header: () => null,
  cell: () => null
})

export const spacerColumn = <TData extends RowData>(): DataGridColumnDef<TData> => ({
  id: '__spacer',
  enableHiding: false,
  enableSorting: false,
  size: 0,
  minSize: 0,
  maxSize: 10000,
  enableResizing: false,
  header: () => null,
  cell: () => null
})

const RowMenuHeader = () => {
  const t = useTranslations('sharedUi.dataGrid')
  return <span className='sr-only'>{t('rowActions')}</span>
}

const RowMenuCell = <TData extends RowData>({ row, column }: DataGridCellContext<TData, unknown>) => {
  const t = useTranslations('sharedUi.dataGrid')
  const hasMenu = use(DataGridRowMenuContext)
  const quickAction = column.columnDef.meta?.rowQuickAction
  const contextual = Boolean(quickAction)
  return (
    <div className='flex items-center justify-end'>
      <RowActions visible={!contextual}>
        {contextual ? (
          <span
            data-slot='data-grid-quick-action'
            className='touch-control inline-flex size-8 shrink-0'
          >
            {quickAction?.(row)}
          </span>
        ) : null}
        {hasMenu ? (
          <RowActionButton
            label={t('openRowActions')}
            onClick={openContextMenuFromButton}
          >
            <IconDotsVertical className='size-4' />
          </RowActionButton>
        ) : null}
      </RowActions>
    </div>
  )
}

export const rowMenuColumn = <TData extends RowData>(
  quickAction?: (row: DataGridRow<TData>) => ReactNode
): DataGridColumnDef<TData> => ({
  id: '__row_menu',
  enableHiding: false,
  enableSorting: false,
  size: quickAction ? 108 : 48,
  minSize: quickAction ? 108 : 48,
  maxSize: quickAction ? 108 : 48,
  enableResizing: false,
  header: () => <RowMenuHeader />,
  meta: { rowQuickAction: quickAction },
  cell: RowMenuCell
})
