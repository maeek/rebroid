import { Skeleton } from '@/components/ui/skeleton'
import { TableCell, TableRow } from '@/components/ui/table'
import { cn } from '@/lib/utils'
import { columnPaddingClass } from './data-grid-row-cells'
import { getCompactSlot } from './data-grid-slots'
import styles from './data-grid-table.module.css'
import type { DataGridCellSkeleton } from './data-grid'
import type { DataGridTable as ReactTable } from './data-grid-features'
import type { RowData } from '@tanstack/react-table'

const renderLoadingCell = (skeleton: DataGridCellSkeleton | undefined, rowIndex: number, isTitle: boolean) => {
  if (skeleton?.kind === 'custom') return skeleton.render(rowIndex)
  if (skeleton?.kind === 'stacked') {
    const lines = (
      <div className={cn('grid min-w-0', skeleton.gap ?? 'gap-1', isTitle && styles.settingsStack)}>
        <Skeleton className={cn(skeleton.primaryHeight ?? 'h-5', 'max-w-full', skeleton.primaryWidth ?? 'w-[78%]')} />
        <Skeleton
          className={cn(
            skeleton.secondaryHeight ?? 'h-4',
            'max-w-full opacity-70',
            skeleton.secondaryWidth ?? 'w-[42%]'
          )}
        />
      </div>
    )
    if (!skeleton.tile) return lines
    return (
      <div className='flex min-w-0 items-center gap-3'>
        <Skeleton className='size-9 shrink-0 rounded-control' />
        <div className='min-w-0 grow'>{lines}</div>
      </div>
    )
  }
  if (skeleton?.kind === 'badge') {
    return <Skeleton className={cn('h-5 max-w-full rounded-full', skeleton.width ?? 'w-16')} />
  }
  return <Skeleton className={cn('h-4 max-w-full', skeleton?.width ?? 'w-[70%]')} />
}

/** A placeholder row shaped like the visible columns, shown while rows load. */
export const DataGridSkeletonRow = <TData extends RowData>({
  table,
  rowIndex,
  settingsLayout,
  getColumnPixelWidth,
  testId = 'data-grid-skeleton-row'
}: {
  table: ReactTable<TData>
  rowIndex: number
  settingsLayout: boolean
  getColumnPixelWidth: (column: ReturnType<ReactTable<TData>['getVisibleLeafColumns']>[number]) => number
  testId?: string
}) => {
  // The table instance is stable while its columns change in place.
  'use no memo'

  return (
    <TableRow
      role={settingsLayout ? 'row' : undefined}
      aria-hidden='true'
      data-skeleton-row=''
      data-testid={testId}
      // Ready rows have no divider, so placeholders drop it too and keep the same height.
      className='border-b-0 hover:bg-transparent'
    >
      {table.getVisibleLeafColumns().map(column => {
        const widthPx = getColumnPixelWidth(column)
        const isSelectColumn = column.id === '__select'
        const isSpacerColumn = column.id === '__spacer'
        const isRowMenuColumn = column.id === '__row_menu'
        return (
          <TableCell
            key={column.id}
            role={settingsLayout ? 'cell' : undefined}
            data-compact-slot={getCompactSlot(column.columnDef.meta)}
            data-kind={column.columnDef.meta?.kind}
            data-label={column.columnDef.meta?.label}
            data-mobile={column.columnDef.meta?.mobile}
            data-column-id={settingsLayout ? column.id : undefined}
            data-select-cell={isSelectColumn || undefined}
            className={cn('overflow-hidden py-2 align-middle', columnPaddingClass(column.id, 'px-2 text-center'))}
            style={{ width: widthPx, maxWidth: widthPx }}
          >
            <div
              className={cn(
                'min-w-0 overflow-hidden',
                isSelectColumn && 'flex min-h-10 w-8 items-center justify-end overflow-visible',
                isRowMenuColumn && 'flex min-h-10 items-center justify-end overflow-visible',
                column.columnDef.meta?.cellContentClassName
              )}
            >
              {isSelectColumn ? <Skeleton className='size-4 rounded-control' /> : null}
              {isRowMenuColumn ? <Skeleton className='size-8 rounded-control' /> : null}
              {isSpacerColumn || isSelectColumn || isRowMenuColumn
                ? null
                : renderLoadingCell(
                    column.columnDef.meta?.skeleton,
                    rowIndex,
                    getCompactSlot(column.columnDef.meta) === 'title'
                  )}
            </div>
          </TableCell>
        )
      })}
    </TableRow>
  )
}
