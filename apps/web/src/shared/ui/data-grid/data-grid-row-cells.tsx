import { memo } from 'react'
import { flexRender, type RowData } from '@tanstack/react-table'
import { TableCell } from '@/components/ui/table'
import { cn } from '@/lib/utils'
import { getColumnLabel, getCompactSlot } from './data-grid-slots'
import styles from './data-grid-table.module.css'
import type { DataGridCell } from './data-grid-features'

export const columnPaddingClass = (columnId: string, rowMenuClassName: string) => {
  if (columnId === '__select' || columnId === '__spacer') return 'px-0'
  return columnId === '__row_menu' ? rowMenuClassName : 'px-4'
}

type DataGridRowCellsProps<TData extends RowData> = {
  cells: DataGridCell<TData, unknown>[]
  titleColumnId: string | undefined
  settingsLayout: boolean
  getColumnPixelWidth: (column: DataGridCell<TData, unknown>['column']) => number
  /** Column widths, so a resize redraws rows while a stable width function doesn't have to be. */
  widthsKey: string
  /** What the row's checkbox shows: its own state and whether the selection is locked or full. */
  selectionKey: string
}

/**
 * A row's cells, redrawn only when the row's data, its columns, their widths or its own selection change, so selecting
 * one row or polling a list leaves the other rows alone.
 */
const DataGridRowCellsBase = <TData extends RowData>({
  cells,
  titleColumnId,
  settingsLayout,
  getColumnPixelWidth
}: DataGridRowCellsProps<TData>) => {
  'use no memo'

  return (
    <>
      {cells.map(cell => (
        <TableCell
          key={cell.id}
          role={settingsLayout ? 'cell' : undefined}
          data-compact-slot={getCompactSlot(cell.column.columnDef.meta)}
          data-kind={cell.column.columnDef.meta?.kind}
          data-label={getColumnLabel(cell.column.columnDef)}
          data-mobile={cell.column.columnDef.meta?.mobile}
          data-column-id={settingsLayout ? cell.column.id : undefined}
          data-select-cell={cell.column.id === '__select' || undefined}
          data-row-menu-cell={cell.column.id === '__row_menu' || undefined}
          data-grid-title={cell.column.id === titleColumnId || undefined}
          className={cn('overflow-hidden py-2 align-middle', columnPaddingClass(cell.column.id, 'px-2 text-center'))}
          style={{
            width: getColumnPixelWidth(cell.column),
            maxWidth: getColumnPixelWidth(cell.column)
          }}
        >
          <div
            className={cn(
              'min-w-0 overflow-hidden',
              cell.column.id === '__select' && 'flex min-h-10 w-8 items-center justify-end overflow-visible',
              cell.column.id === '__row_menu' && 'flex min-h-10 items-center justify-end overflow-visible',
              cell.column.columnDef.meta?.cellContentClassName
            )}
          >
            {getColumnLabel(cell.column.columnDef) &&
            ['details', 'status'].includes(getCompactSlot(cell.column.columnDef.meta) ?? '') ? (
              <span
                data-grid-label=''
                className={cn(
                  cell.column.columnDef.meta?.showCompactLabel ? 'me-1 text-xs text-foreground-muted' : 'sr-only',
                  styles.settingsOnly
                )}
              >
                {getColumnLabel(cell.column.columnDef)}{' '}
              </span>
            ) : null}
            {flexRender(cell.column.columnDef.cell, cell.getContext())}
          </div>
        </TableCell>
      ))}
    </>
  )
}

/**
 * Cells match when they show the same row data through the same columns. A poll that changes one row rebuilds every
 * TanStack row object, but TanStack Query keeps unchanged rows identical, so only the changed row redraws.
 */
const sameCells = <TData extends RowData>(
  previous: DataGridCell<TData, unknown>[],
  next: DataGridCell<TData, unknown>[]
) =>
  previous === next ||
  (previous.length === next.length &&
    previous.every(
      (cell, index) =>
        cell.row.original === next[index]?.row.original && cell.column.columnDef === next[index]?.column.columnDef
    ))

export const DataGridRowCells = memo(
  DataGridRowCellsBase,
  (previous, next) =>
    sameCells(previous.cells, next.cells) &&
    previous.titleColumnId === next.titleColumnId &&
    previous.settingsLayout === next.settingsLayout &&
    previous.widthsKey === next.widthsKey &&
    previous.selectionKey === next.selectionKey
) as typeof DataGridRowCellsBase
