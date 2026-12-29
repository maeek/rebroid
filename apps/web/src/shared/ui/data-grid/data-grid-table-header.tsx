import { type ReactNode, type Ref } from 'react'
import { IconChevronDown, IconChevronUp } from '@tabler/icons-react'
import { flexRender, type RowData } from '@tanstack/react-table'
import { useTranslations } from 'next-intl'
import { TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { cn } from '@/lib/utils'
import { DataGridColumnResize } from './data-grid-column-resize'
import { columnPaddingClass } from './data-grid-row-cells'
import { getCompactSlot } from './data-grid-slots'
import styles from './data-grid-table.module.css'
import type { DataGridTable as ReactTable } from './data-grid-features'

/** Column headers with sorting, resizing and the column visibility menu on the last visible column. */
export const DataGridTableHeader = <TData extends RowData>({
  ref,
  table,
  settingsLayout,
  windowed,
  sticky,
  loading,
  lastVisibleColumnId,
  columnVisibilityMenu,
  getColumnPixelWidth
}: {
  ref: Ref<HTMLTableSectionElement>
  table: ReactTable<TData>
  settingsLayout: boolean
  windowed: boolean
  sticky: boolean
  loading: boolean
  lastVisibleColumnId?: string
  columnVisibilityMenu: ReactNode
  getColumnPixelWidth: (column: ReturnType<ReactTable<TData>['getVisibleLeafColumns']>[number]) => number
}) => {
  // The table instance is stable while its sorting and columns change in place.
  'use no memo'
  const t = useTranslations('sharedUi.dataGrid')

  return (
    <TableHeader
      ref={ref}
      role={settingsLayout ? 'rowgroup' : undefined}
      className={cn(
        '[&_tr]:border-b [&_tr]:border-surface-border/50',
        // Firefox paints collapsed row borders beneath a sticky header's background, so the cells draw the line.
        sticky &&
          'sticky top-0 z-[2] bg-surface-editor [&_tr]:border-b-0 [&_th]:shadow-[inset_0_-1px_0_color-mix(in_oklab,var(--color-surface-border)_50%,transparent)]'
      )}
    >
      {table.getHeaderGroups().map((headerGroup, index) => (
        <TableRow
          key={headerGroup.id}
          role={settingsLayout ? 'row' : undefined}
          aria-rowindex={windowed ? index + 1 : undefined}
          data-sort-label={settingsLayout ? t('view.sortBy') : undefined}
          className='hover:bg-transparent'
        >
          {headerGroup.headers.map(header => {
            const canSort = header.column.getCanSort()
            const canResize = header.column.getCanResize()
            const isSelectColumn = header.column.id === '__select'
            const isSpacerColumn = header.column.id === '__spacer'
            const hasColumnVisibilityMenu = header.column.id === lastVisibleColumnId && Boolean(columnVisibilityMenu)
            const widthPx = getColumnPixelWidth(header.column)
            const sortDirection = header.column.getIsSorted()
            let ariaSort: 'ascending' | 'descending' | 'none' | undefined
            if (canSort) ariaSort = 'none'
            if (sortDirection === 'asc') ariaSort = 'ascending'
            if (sortDirection === 'desc') ariaSort = 'descending'
            return (
              <TableHead
                key={header.id}
                role={settingsLayout ? 'columnheader' : undefined}
                data-compact-slot={getCompactSlot(header.column.columnDef.meta)}
                data-kind={header.column.columnDef.meta?.kind}
                data-column-id={settingsLayout ? header.column.id : undefined}
                data-select-cell={isSelectColumn || undefined}
                className={cn(
                  'h-9 overflow-hidden py-1.5 text-xs font-normal text-foreground-muted touch:h-11 touch:py-0',
                  hasColumnVisibilityMenu ? 'sticky end-0 z-[1] pointer-events-none' : 'relative',
                  columnPaddingClass(header.column.id, 'px-2')
                )}
                aria-sort={ariaSort}
                style={{
                  width: isSpacerColumn ? undefined : widthPx,
                  maxWidth: isSpacerColumn ? undefined : widthPx
                }}
              >
                <div
                  className={cn(
                    'min-w-0',
                    isSelectColumn && 'flex w-8 items-center justify-end',
                    canResize && 'pr-2',
                    hasColumnVisibilityMenu && 'pr-10'
                  )}
                >
                  {!header.isPlaceholder && canSort ? (
                    <button
                      type='button'
                      className='group/sort flex w-full min-w-0 items-center gap-1 rounded-control text-left hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring touch:min-h-11'
                      onClick={header.column.getToggleSortingHandler()}
                    >
                      <span className='min-w-0 truncate'>
                        {flexRender(header.column.columnDef.header, header.getContext())}
                      </span>
                      {sortDirection === 'asc' ? <IconChevronUp className='size-3 shrink-0' /> : null}
                      {sortDirection === 'desc' ? <IconChevronDown className='size-3 shrink-0' /> : null}
                      {/* An unsorted column hints at its sort only on hover or focus. */}
                      {sortDirection ? null : (
                        <IconChevronUp
                          aria-hidden
                          className='size-3 shrink-0 opacity-0 transition-opacity group-hover/sort:opacity-50 group-focus-visible/sort:opacity-50'
                        />
                      )}
                    </button>
                  ) : null}
                  {!header.isPlaceholder && !canSort ? (
                    <div className='min-w-0 truncate'>
                      {flexRender(header.column.columnDef.header, header.getContext())}
                    </div>
                  ) : null}
                </div>
                {canResize && !loading ? (
                  <DataGridColumnResize
                    header={header}
                    table={table}
                    className={styles.desktopControl}
                  />
                ) : null}
                {hasColumnVisibilityMenu ? (
                  <div
                    className={cn(
                      'pointer-events-auto absolute end-0.5 top-1/2 -translate-y-1/2 rounded-full bg-surface-editor',
                      styles.desktopControl
                    )}
                  >
                    {columnVisibilityMenu}
                  </div>
                ) : null}
              </TableHead>
            )
          })}
        </TableRow>
      ))}
    </TableHeader>
  )
}
