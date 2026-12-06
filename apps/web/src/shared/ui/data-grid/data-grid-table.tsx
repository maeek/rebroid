import {
  Fragment,
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject
} from 'react'
import { IconChevronDown, IconChevronUp } from '@tabler/icons-react'
import { flexRender, type Row, type Table as ReactTable } from '@tanstack/react-table'
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from '@/components/ui/context-menu'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { cn } from '@/lib/utils'
import { useListVirtualizer } from '@/shared/ui/use-list-virtualizer'
import pageStyles from '../page/page-toolbar.module.css'
import { DataGridColumnResize } from './data-grid-column-resize'
import { DataGridEmptyState } from './data-grid-empty-state'
import { DataGridScrollControls } from './data-grid-scroll-controls'
import styles from './data-grid-table.module.css'
import type {
  DataGridCellSkeleton,
  DataGridLoadingState,
  DataGridProps,
  DataGridRowActivation,
  DataGridRowFocus,
  DataGridSelectionState
} from './data-grid'

type DataGridTableProps<TData> = {
  table: ReactTable<TData>
  tableContainerRef: RefObject<HTMLDivElement | null>
  scrollStart: boolean
  scrollEnd: boolean
  renderedTableWidth: number
  minWidth?: string
  getColumnPixelWidth: (column: ReturnType<ReactTable<TData>['getVisibleLeafColumns']>[number]) => number
  lastVisibleColumnId?: string
  columnVisibilityMenu: ReactNode
  selection?: DataGridSelectionState
  getRowId: (row: TData) => string
  getRowGroupLabel?: (row: TData) => string
  emptyState?: ReactNode
  rowContextMenu?: (row: Row<TData>) => ReactNode
  rowActivation?: DataGridRowActivation<TData>
  virtualized?: DataGridProps<TData>['virtualized']
  focusRow?: DataGridRowFocus
  onContextMenuRow: (row: Row<TData>) => void
  loading?: DataGridLoadingState
}

const interactiveRowTargetSelector = [
  'a',
  'button',
  'input',
  'label',
  'select',
  'textarea',
  'summary',
  '[contenteditable="true"]',
  '[data-row-activation-ignore]',
  '[tabindex]:not([tabindex="-1"])',
  '[role="button"]',
  '[role="checkbox"]',
  '[role="link"]',
  '[role="menuitem"]',
  '[role="switch"]'
].join(',')

const isNestedInteractiveTarget = (target: EventTarget | null, row: HTMLTableRowElement) => {
  if (!(target instanceof Element) || target === row) return false
  const interactiveTarget = target.closest(interactiveRowTargetSelector)
  return interactiveTarget !== null && interactiveTarget !== row
}

const estimateRowHeight = () => 64

const renderLoadingCell = (skeleton: DataGridCellSkeleton | undefined, rowIndex: number, isTitle: boolean) => {
  if (skeleton?.kind === 'custom') return skeleton.render(rowIndex)
  if (skeleton?.kind === 'stacked') {
    return (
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
  }
  if (skeleton?.kind === 'badge') {
    return <Skeleton className={cn('h-5 max-w-full rounded-full', skeleton.width ?? 'w-16')} />
  }
  return <Skeleton className={cn('h-4 max-w-full', skeleton?.width ?? 'w-[70%]')} />
}

export const DataGridTable = <TData,>({
  table,
  tableContainerRef,
  scrollStart,
  scrollEnd,
  renderedTableWidth,
  minWidth,
  getColumnPixelWidth,
  lastVisibleColumnId,
  columnVisibilityMenu,
  selection,
  getRowId,
  getRowGroupLabel,
  emptyState,
  rowContextMenu,
  rowActivation,
  virtualized,
  focusRow,
  onContextMenuRow,
  loading
}: DataGridTableProps<TData>) => {
  'use no memo'

  // TanStack updates the row model in place while keeping the table instance stable.
  const rows = table.getRowModel().rows
  const isEmpty = !loading && rows.length === 0
  const windowed = Boolean(virtualized && !loading && !getRowGroupLabel && rows.length > 32)
  const headerRef = useRef<HTMLTableSectionElement>(null)
  const [headerHeight, setHeaderHeight] = useState(0)
  const [focusedId, setFocusedId] = useState<string>()
  const [menuId, setMenuId] = useState<string>()
  const requestedId = focusRow?.id
  const pinnedIndices = useMemo(
    () => [requestedId, focusedId, menuId].map(id => (id ? rows.findIndex(row => row.id === id) : -1)),
    [requestedId, focusedId, menuId, rows]
  )
  const requestedIndex = pinnedIndices[0]
  const getItemKey = useCallback((index: number) => rows[index].id, [rows])
  const resetKey = virtualized ? JSON.stringify([virtualized.resetKey, table.getState().sorting]) : undefined
  const virtualRows = useListVirtualizer<HTMLTableRowElement>({
    enabled: windowed,
    count: rows.length,
    scrollRef: tableContainerRef,
    estimateSize: estimateRowHeight,
    getItemKey,
    pinnedIndices,
    scrollMargin: headerHeight,
    resetKey
  })
  const virtualItems = virtualRows.getVirtualItems()
  const requestedRowReady = !windowed || requestedIndex < 0 || virtualItems.some(item => item.index === requestedIndex)

  useLayoutEffect(() => {
    const header = headerRef.current
    if (!windowed || !header) return
    const measure = () => setHeaderHeight(header.offsetHeight)
    measure()
    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(measure)
    observer?.observe(header)
    return () => observer?.disconnect()
  }, [windowed])

  useLayoutEffect(() => {
    if (!focusRow || loading || !requestedRowReady) return
    const row = tableContainerRef.current?.querySelector<HTMLElement>(`[data-grid-row-index="${requestedIndex}"]`)
    const target = focusRow.selector ? row?.querySelector<HTMLElement>(focusRow.selector) : row
    target?.focus({ preventScroll: true })
    target?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
    focusRow.onComplete?.(Boolean(target))
  }, [focusRow, loading, requestedIndex, requestedRowReady, tableContainerRef])

  const settingsLayout = table.getAllLeafColumns().some(column => column.columnDef.meta?.compactSlot === 'title')
  const rowGroups = new Map<string | undefined, Row<TData>[]>()
  if (getRowGroupLabel && rows.length > 0) {
    for (const row of rows) {
      const label = getRowGroupLabel(row.original)
      const group = rowGroups.get(label)
      if (group) group.push(row)
      else rowGroups.set(label, [row])
    }
  } else {
    rowGroups.set(undefined, windowed ? virtualItems.map(item => rows[item.index]) : rows)
  }
  const columnsCount = table.getVisibleLeafColumns().length
  const headerGroups = table.getHeaderGroups()
  const spacer = (height: number) =>
    height > 0 ? (
      <tr
        className={styles.virtualSpacer}
        aria-hidden='true'
      >
        <td
          colSpan={columnsCount}
          style={{ height }}
        />
      </tr>
    ) : null

  return (
    <>
      <div
        className={cn(styles.scrollFrame, settingsLayout && styles.settingsFrame)}
        data-scroll-start={scrollStart || undefined}
        data-scroll-end={scrollEnd || undefined}
      >
        <Table
          role={settingsLayout ? 'table' : undefined}
          aria-rowcount={windowed ? rows.length + headerGroups.length : undefined}
          className={cn('table-fixed', settingsLayout && styles.settings)}
          containerClassName={cn(
            windowed ? styles.virtualViewport : 'overflow-x-auto overflow-y-hidden',
            windowed && virtualized?.fillPage && pageStyles.listViewport,
            (scrollStart || scrollEnd) && 'pb-4',
            !isEmpty && 'border-b border-surface-border/40'
          )}
          containerRef={tableContainerRef}
          containerProps={
            windowed
              ? {
                  role: 'region',
                  'aria-label': virtualized?.label,
                  tabIndex: 0,
                  style: { scrollPaddingTop: headerHeight }
                }
              : undefined
          }
          style={{
            width: renderedTableWidth,
            minWidth: minWidth ? `max(100%, ${minWidth})` : '100%'
          }}
        >
          <TableHeader
            ref={headerRef}
            role={settingsLayout ? 'rowgroup' : undefined}
            className={cn(
              'bg-surface-editor [clip-path:inset(0_round_var(--shape-control))] [&_tr]:border-b-0',
              windowed && 'sticky top-0 z-[2]'
            )}
          >
            {headerGroups.map((headerGroup, index) => (
              <TableRow
                key={headerGroup.id}
                role={settingsLayout ? 'row' : undefined}
                aria-rowindex={windowed ? index + 1 : undefined}
                className='hover:bg-transparent'
              >
                {headerGroup.headers.map(header => {
                  const canSort = header.column.getCanSort()
                  const canResize = header.column.getCanResize()
                  const isSelectColumn = header.column.id === '__select'
                  const isSpacerColumn = header.column.id === '__spacer'
                  const isRowMenuColumn = header.column.id === '__row_menu'
                  const hasColumnVisibilityMenu =
                    header.column.id === lastVisibleColumnId && Boolean(columnVisibilityMenu)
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
                      data-compact-slot={header.column.columnDef.meta?.compactSlot}
                      data-column-id={settingsLayout ? header.column.id : undefined}
                      className={cn(
                        'overflow-hidden py-2 text-xs font-medium touch:h-11 touch:py-0',
                        hasColumnVisibilityMenu ? 'sticky end-0 z-[1] pointer-events-none' : 'relative',
                        isSelectColumn || isSpacerColumn ? 'px-0' : isRowMenuColumn ? 'px-2' : 'px-4'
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
                          isSelectColumn && 'flex w-12 items-center justify-center',
                          canResize && 'pr-2',
                          hasColumnVisibilityMenu && 'pr-10'
                        )}
                      >
                        {header.isPlaceholder ? null : canSort ? (
                          <button
                            type='button'
                            className='flex w-full min-w-0 items-center gap-1 rounded-control text-left hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring touch:min-h-11'
                            onClick={header.column.getToggleSortingHandler()}
                          >
                            <span className='min-w-0 truncate'>
                              {flexRender(header.column.columnDef.header, header.getContext())}
                            </span>
                            {sortDirection === 'asc' ? <IconChevronUp className='size-3 shrink-0' /> : null}
                            {sortDirection === 'desc' ? <IconChevronDown className='size-3 shrink-0' /> : null}
                          </button>
                        ) : (
                          <div className='min-w-0 truncate'>
                            {flexRender(header.column.columnDef.header, header.getContext())}
                          </div>
                        )}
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
          {Array.from(rowGroups, ([label, groupRows]) => (
            <TableBody
              key={label ?? ''}
              role={settingsLayout ? 'rowgroup' : undefined}
              aria-label={label}
              className={label ? 'border-t border-surface-border/40 first-of-type:border-t-0' : undefined}
            >
              {label ? (
                <TableRow
                  role={settingsLayout ? 'row' : undefined}
                  className='border-b-0 hover:bg-transparent'
                >
                  <TableHead
                    role={settingsLayout ? 'rowheader' : undefined}
                    scope='rowgroup'
                    colSpan={table.getVisibleLeafColumns().length}
                    className='h-auto px-4 pt-4 pb-1 text-sm font-medium text-foreground'
                  >
                    {label}
                  </TableHead>
                </TableRow>
              ) : null}
              {loading
                ? Array.from({ length: label ? groupRows.length : (loading.rowCount ?? 6) }).map((_, rowIndex) => (
                    <TableRow
                      key={rowIndex}
                      role={settingsLayout ? 'row' : undefined}
                      aria-hidden='true'
                      data-testid='data-grid-skeleton-row'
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
                            data-compact-slot={column.columnDef.meta?.compactSlot}
                            data-column-id={settingsLayout ? column.id : undefined}
                            className={cn(
                              'overflow-hidden py-2 align-middle',
                              isSelectColumn || isSpacerColumn ? 'px-0' : isRowMenuColumn ? 'px-2 text-center' : 'px-4'
                            )}
                            style={{ width: widthPx, maxWidth: widthPx }}
                          >
                            <div
                              className={cn(
                                'min-w-0 overflow-hidden',
                                isSelectColumn && 'flex min-h-10 w-12 items-center justify-center overflow-visible',
                                isRowMenuColumn && 'flex min-h-10 items-center justify-end overflow-visible',
                                column.columnDef.meta?.cellContentClassName
                              )}
                            >
                              {isSpacerColumn ? null : isSelectColumn ? (
                                <Skeleton className='size-4 rounded-control' />
                              ) : isRowMenuColumn ? (
                                <Skeleton className='size-8 rounded-control' />
                              ) : (
                                renderLoadingCell(
                                  column.columnDef.meta?.skeleton,
                                  rowIndex,
                                  column.columnDef.meta?.compactSlot === 'title'
                                )
                              )}
                            </div>
                          </TableCell>
                        )
                      })}
                    </TableRow>
                  ))
                : groupRows.map((row, renderedIndex) => {
                    const item = windowed ? virtualItems[renderedIndex] : undefined
                    const rowIndex = item?.index ?? renderedIndex
                    const rowFocusRequested = row.id === requestedId && !focusRow?.selector
                    let tabIndex = rowActivation ? 0 : undefined
                    if ((rowFocusRequested || row.id === focusedId) && tabIndex === undefined) tabIndex = -1
                    const rowContent = (
                      <TableRow
                        key={row.id}
                        ref={item ? virtualRows.measureElement : undefined}
                        role={settingsLayout ? 'row' : undefined}
                        aria-rowindex={item ? item.index + headerGroups.length + 1 : undefined}
                        data-index={item?.index}
                        data-grid-row-index={rowIndex}
                        data-reorder-id={getRowId(row.original)}
                        data-row-actions-scope
                        aria-label={rowActivation?.getLabel(row.original)}
                        className={cn(
                          'transition-none hover:bg-surface-band/50',
                          '[clip-path:inset(0_round_var(--shape-control))]',
                          'data-[state=selected]:bg-primary/8',
                          'data-[state=selected]:hover:bg-primary/12 dark:data-[state=selected]:bg-primary/10',
                          'oled:data-[state=selected]:bg-primary/12 oled:data-[state=selected]:hover:bg-primary/16',
                          rowActivation &&
                            'cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
                          !rowActivation &&
                            row.id === focusedId &&
                            'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring'
                        )}
                        data-state={selection?.selectedIds.has(getRowId(row.original)) ? 'selected' : undefined}
                        tabIndex={tabIndex}
                        onFocus={virtualized ? () => setFocusedId(row.id) : undefined}
                        onBlur={
                          virtualized
                            ? event => {
                                if (!event.currentTarget.contains(event.relatedTarget)) {
                                  setFocusedId(current => (current === row.id ? undefined : current))
                                }
                              }
                            : undefined
                        }
                        onClick={event => {
                          if (!rowActivation || isNestedInteractiveTarget(event.target, event.currentTarget)) return
                          rowActivation.onActivate(row.original)
                        }}
                        onContextMenu={() => onContextMenuRow(row)}
                        onKeyDown={event => {
                          if (!rowActivation || event.target !== event.currentTarget) return
                          if (event.key !== 'Enter' && event.key !== ' ') return
                          event.preventDefault()
                          rowActivation.onActivate(row.original)
                        }}
                      >
                        {row.getVisibleCells().map(cell => (
                          <TableCell
                            key={cell.id}
                            role={settingsLayout ? 'cell' : undefined}
                            data-compact-slot={cell.column.columnDef.meta?.compactSlot}
                            data-column-id={settingsLayout ? cell.column.id : undefined}
                            className={cn(
                              'overflow-hidden py-2 align-middle',
                              cell.column.id === '__select' || cell.column.id === '__spacer'
                                ? 'px-0'
                                : cell.column.id === '__row_menu'
                                  ? 'px-2 text-center'
                                  : 'px-4'
                            )}
                            style={{
                              width: getColumnPixelWidth(cell.column),
                              maxWidth: getColumnPixelWidth(cell.column)
                            }}
                          >
                            <div
                              className={cn(
                                'min-w-0 overflow-hidden',
                                cell.column.id === '__select' &&
                                  'flex min-h-10 w-12 items-center justify-center overflow-visible',
                                cell.column.id === '__row_menu' &&
                                  'flex min-h-10 items-center justify-end overflow-visible',
                                cell.column.columnDef.meta?.cellContentClassName
                              )}
                            >
                              {cell.column.columnDef.meta?.label &&
                              ['details', 'status'].includes(cell.column.columnDef.meta.compactSlot ?? '') ? (
                                <span
                                  className={cn(
                                    cell.column.columnDef.meta.showCompactLabel
                                      ? 'me-1 text-xs text-foreground-muted'
                                      : 'sr-only',
                                    styles.settingsOnly
                                  )}
                                >
                                  {cell.column.columnDef.meta.label}{' '}
                                </span>
                              ) : null}
                              {flexRender(cell.column.columnDef.cell, cell.getContext())}
                            </div>
                          </TableCell>
                        ))}
                      </TableRow>
                    )

                    const content = rowContextMenu ? (
                      <ContextMenu
                        onOpenChange={
                          virtualized
                            ? open => {
                                setMenuId(current => (open ? row.id : current === row.id ? undefined : current))
                              }
                            : undefined
                        }
                      >
                        <ContextMenuTrigger asChild>{rowContent}</ContextMenuTrigger>
                        <ContextMenuContent>{rowContextMenu(row)}</ContextMenuContent>
                      </ContextMenu>
                    ) : (
                      rowContent
                    )
                    const gap = item ? item.start - (virtualItems[renderedIndex - 1]?.end ?? headerHeight) : 0
                    return (
                      <Fragment key={row.id}>
                        {spacer(gap)}
                        {content}
                      </Fragment>
                    )
                  })}
              {windowed
                ? spacer(virtualRows.getTotalSize() + headerHeight - (virtualItems.at(-1)?.end ?? headerHeight))
                : null}
            </TableBody>
          ))}
        </Table>
      </div>
      {windowed && virtualized?.fillPage ? (
        <DataGridScrollControls
          virtualizer={virtualRows}
          label={virtualized.label}
          headerHeight={headerHeight}
        />
      ) : null}
      {isEmpty ? (emptyState ?? <DataGridEmptyState />) : null}
    </>
  )
}
