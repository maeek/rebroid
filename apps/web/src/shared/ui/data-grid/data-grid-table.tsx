import {
  Fragment,
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type HTMLAttributes,
  type ReactNode,
  type RefObject
} from 'react'
import { useTranslations } from 'next-intl'
import { createPortal } from 'react-dom'
import { panelSurfaceClassName } from '@/components/ui/surface'
import { Table, TableBody } from '@/components/ui/table'
import { cn } from '@/lib/utils'
import { useListVirtualizer } from '@/shared/ui/use-list-virtualizer'
import { DataGridBodyRow, type DataGridRowPins, type DataGridTableDetails } from './data-grid-body-row'
import { DataGridCellContext } from './data-grid-cell-hint'
import { focusHiddenCellText } from './data-grid-cell-text'
import { DataGridCellTooltip } from './data-grid-cell-tooltip'
import { DataGridEmptyState, DataGridEmptyContext } from './data-grid-empty-state'
import { DataGridFilteredFooter } from './data-grid-filtered-footer'
import { DataGridLoadMoreFooter, type DataGridLoadMore } from './data-grid-load-more'
import { flattenRowGroups, groupRowsByLabel } from './data-grid-row-entries'
import { nextOpenMenuId } from './data-grid-row-interactions'
import { DataGridRowSheet } from './data-grid-row-sheet'
import { DataGridScrollControls } from './data-grid-scroll-controls'
import { DataGridGroupRow, DataGridSpacerRow, type WindowedRow } from './data-grid-section-rows'
import { DataGridSkeletonRow } from './data-grid-skeleton-row'
import { getCompactSlot } from './data-grid-slots'
import { DataGridTableHeader } from './data-grid-table-header'
import styles from './data-grid-table.module.css'
import { DataGridTouchSelection } from './data-grid-touch-selection'
import { DataGridViewOptions } from './data-grid-view-options'
import { useGridDensity } from './use-grid-density'
import { useGridLoadMore } from './use-grid-load-more'
import { useGridRowFocus } from './use-grid-row-focus'
import { DataGridViewOptionsHost, useCardsShown } from './use-grid-view'
import { useRowSelectionGestures } from './use-row-selection-gestures'
import type {
  DataGridLoadingState,
  DataGridProps,
  DataGridRowActivation,
  DataGridRowFocus,
  DataGridSelectionState
} from './data-grid'
import type { DataGridRow, DataGridTable as ReactTable } from './data-grid-features'
import type { RowData } from '@tanstack/react-table'

type DataGridTableProps<TData extends RowData> = {
  fillPage?: boolean
  unfilteredCount?: number
  loadMore?: DataGridLoadMore
  table: ReactTable<TData>
  /** Whether a column is the title, which the narrow list and the cards need. */
  settingsLayout: boolean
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
  rowContextMenu?: (row: DataGridRow<TData>) => ReactNode
  rowActivation?: DataGridRowActivation<TData>
  details?: DataGridTableDetails
  virtualized?: DataGridProps<TData>['virtualized']
  focusRow?: DataGridRowFocus
  onContextMenuRow: (row: DataGridRow<TData>) => void
  loading?: DataGridLoadingState
}

const estimateRowHeight = () => 64

export const DataGridTable = <TData extends RowData>({
  table,
  settingsLayout,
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
  details,
  virtualized,
  focusRow,
  onContextMenuRow,
  loading,
  loadMore,
  fillPage,
  unfilteredCount
}: DataGridTableProps<TData>) => {
  'use no memo'

  const t = useTranslations('sharedUi.dataGrid')

  // TanStack updates the row model in place while keeping the table instance stable.
  const rows = table.getRowModel().rows
  const isEmpty = !loading && rows.length === 0
  // A page-filling grid scrolls its rows inside the panel; with no rows, the panel shows its empty state instead.
  const contained = fillPage && !isEmpty
  // One or two rows need no height set aside for them, so the page just flows around them.
  const limitedToScreen = contained && (loading ? (loading.rowCount ?? 6) : rows.length) > 2
  const density = useGridDensity()
  // Group headers and rows share one flat list, so grouped grids can be windowed like flat ones.
  const entries = useMemo(() => flattenRowGroups(rows, getRowGroupLabel), [rows, getRowGroupLabel])
  const cards = useCardsShown() && settingsLayout
  const viewOptionsHost = useContext(DataGridViewOptionsHost)
  // Cards stand side by side, which the window of rows cannot measure. The browser skips drawing those out of view.
  const windowed = Boolean(virtualized && !loading && !cards && entries.list.length > 32)
  const headerRef = useRef<HTMLTableSectionElement>(null)
  const [headerHeight, setHeaderHeight] = useState(0)
  const [focusedId, setFocusedId] = useState<string>()
  const [menuId, setMenuId] = useState<string>()
  const [sheet, setSheet] = useState<{ id: string; open: boolean }>()
  const emptyContext = useContext(DataGridEmptyContext)
  const requestedId = focusRow?.id
  const pinnedIndices = useMemo(
    () => [requestedId, focusedId, menuId].map(id => (id ? (entries.indexById.get(id) ?? -1) : -1)),
    [requestedId, focusedId, menuId, entries]
  )
  const requestedIndex = pinnedIndices[0]
  const getItemKey = useCallback((index: number) => entries.list[index].key, [entries])
  const resetKey = virtualized ? JSON.stringify([virtualized.resetKey, table.state.sorting]) : undefined
  const virtualRows = useListVirtualizer<HTMLTableRowElement>({
    enabled: windowed,
    count: entries.list.length,
    scrollRef: tableContainerRef,
    estimateSize: estimateRowHeight,
    getItemKey,
    pinnedIndices,
    scrollMargin: headerHeight,
    resetKey
  })
  const virtualItems = virtualRows.getVirtualItems()
  type GridVirtualItem = (typeof virtualItems)[number]
  // Windowed grids ask for the next page once the last ten rows come into range.
  const lastRenderedIndex = virtualItems.at(-1)?.index ?? -1
  const nearEnd = windowed && lastRenderedIndex >= entries.list.length - 10
  useGridLoadMore({ loadMore, nearEnd, windowed, contained: Boolean(contained), viewportRef: tableContainerRef })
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

  const { focusEntry, focusCard } = useGridRowFocus({
    entries,
    containerRef: tableContainerRef,
    focusRow,
    requested: { index: requestedIndex, ready: requestedRowReady },
    loading: Boolean(loading),
    windowed,
    scrollToIndex: virtualRows.scrollToIndex,
    virtualItems
  })

  const widthsKey = table
    .getVisibleLeafColumns()
    .map(column => getColumnPixelWidth(column))
    .join(',')
  const selectionLimitReached = selection ? selection.selectedIds.size >= (selection.maxSelected ?? Infinity) : false
  const rowSelectionKey = (id: string) =>
    selection ? `${selection.selectedIds.has(id)}:${Boolean(selection.disabled)}:${selectionLimitReached}` : ''
  // The title column carries the row's name and link; other columns stay quiet so it reads first.
  const visibleColumns = table.getVisibleLeafColumns()
  const titleColumnId = (
    visibleColumns.find(column => getCompactSlot(column.columnDef.meta) === 'title') ??
    visibleColumns.find(column => !['__select', '__spacer', '__row_menu'].includes(column.id))
  )?.id
  const gestures = useRowSelectionGestures(selection, loading)
  const { touchSelection, touchLayout, selecting } = gestures
  const sheetRow = sheet ? table.getRowModel().rowsById[sheet.id] : undefined
  const rowTitle = (row: DataGridRow<TData>) => {
    const value = titleColumnId ? row.getValue(titleColumnId) : undefined
    return typeof value === 'string' && value ? value : (rowActivation?.getLabel(row.original) ?? t('rowActions'))
  }
  const rowGroups = groupRowsByLabel(entries.list, rows, Boolean(getRowGroupLabel))
  const columnsCount = table.getVisibleLeafColumns().length
  const headerGroups = table.getHeaderGroups()
  const windowedRow = (item: GridVirtualItem | undefined): WindowedRow | undefined =>
    item && {
      ref: virtualRows.measureElement,
      index: item.index,
      ariaRowIndex: item.index + headerGroups.length + 1
    }
  const pins: DataGridRowPins | undefined = virtualized && {
    onFocusChange: (id, focused) =>
      setFocusedId(current => {
        if (focused) return id
        return current === id ? undefined : current
      }),
    onMenuOpenChange: (id, open) => setMenuId(current => nextOpenMenuId(current, id, open))
  }
  let escape: (() => void) | undefined
  if (details?.openId) escape = details.close
  else if (gestures.clearable) escape = gestures.clear
  // With nothing selected, the next Escape clears the search.
  else if (emptyContext?.hasSearch) escape = emptyContext.clearSearch

  const renderRow = (row: DataGridRow<TData>, item: GridVirtualItem | undefined, rowIndex: number) => (
    <DataGridBodyRow
      key={row.id}
      row={row}
      rowIndex={rowIndex}
      reorderId={getRowId(row.original)}
      windowedRow={windowedRow(item)}
      settingsLayout={settingsLayout}
      selected={Boolean(selection?.selectedIds.has(getRowId(row.original)))}
      gestures={gestures}
      rowActivation={rowActivation}
      details={details}
      menu={rowContextMenu?.(row)}
      hasContextMenu={Boolean(rowContextMenu)}
      pins={pins}
      keys={{
        move: (element, step) => {
          if (cards) focusCard(element, step)
          else focusEntry(entries.indexById.get(row.id) ?? -1, step)
        },
        // Sideways goes through what the row cuts off. Past that it goes to the next card, or scrolls the table.
        moveSideways: (element, step) => {
          if (focusHiddenCellText(element, step)) return true
          if (cards) focusEntry(entries.indexById.get(row.id) ?? -1, step)
          return cards
        },
        toggleSelected: selection && (() => gestures.toggle(row.id)),
        escape
      }}
      onContextMenuRow={onContextMenuRow}
      onOpenSheet={() => setSheet({ id: row.id, open: true })}
      cells={{ titleColumnId, getColumnPixelWidth, widthsKey, selectionKey: rowSelectionKey(row.id) }}
    />
  )
  const renderGroupRow = (label: string, count: number, item?: GridVirtualItem) => (
    <DataGridGroupRow
      label={label}
      count={loading ? undefined : count}
      colSpan={columnsCount}
      settingsLayout={settingsLayout}
      windowedRow={windowedRow(item)}
    />
  )

  const skeletonRow = (rowIndex: number, testId?: string) => (
    <DataGridSkeletonRow
      key={rowIndex}
      table={table}
      rowIndex={rowIndex}
      settingsLayout={settingsLayout}
      getColumnPixelWidth={getColumnPixelWidth}
      testId={testId}
    />
  )
  // The next page's placeholders sit at the end of the list, inside the panel, where its rows will appear.
  const loadingMore = Boolean(loadMore?.loading && !loading && !isEmpty)
  const moreRows = loadingMore
    ? Array.from({ length: 3 }, (_, index) => skeletonRow(rows.length + index, 'data-grid-more-row'))
    : null

  // A scrolling viewport is focusable so keyboards can scroll it; a page-filling one is sized by the page rules.
  const viewportProps: (HTMLAttributes<HTMLDivElement> & { 'data-grid-viewport'?: 'fill' }) | undefined =
    windowed || contained
      ? {
          role: virtualized?.label ? 'region' : undefined,
          'aria-label': virtualized?.label,
          'data-grid-viewport': limitedToScreen ? 'fill' : undefined,
          tabIndex: 0,
          style: { scrollPaddingTop: headerHeight }
        }
      : undefined

  const panel = (
    <div
      data-slot='data-grid-panel'
      data-selecting={selecting || undefined}
      data-touch-select={touchLayout ? '' : undefined}
      // Cards stand on the page, each on a tone of its own. The empty state keeps the panel.
      data-cards={(cards && !isEmpty) || undefined}
      data-density={cards ? undefined : density}
      className={cn(panelSurfaceClassName, styles.panel, 'grid min-w-0 p-1')}
    >
      <div
        className={styles.scrollFrame}
        data-scroll-start={scrollStart || undefined}
        data-scroll-end={scrollEnd || undefined}
      >
        {settingsLayout && !isEmpty && touchLayout ? (
          <DataGridTouchSelection
            selecting={selecting}
            disabled={
              !touchSelection || Boolean(loading) || !rows.some(row => touchSelection.canSelectId?.(row.id) !== false)
            }
            onSelect={gestures.startSelecting}
            onDone={gestures.clear}
          />
        ) : null}
        <DataGridCellTooltip containerRef={tableContainerRef} />
        <Table
          role={settingsLayout ? 'table' : undefined}
          aria-rowcount={windowed ? entries.list.length + headerGroups.length : undefined}
          className={cn('table-fixed', settingsLayout && styles.settings, cards && styles.cards)}
          containerClassName={cn(
            windowed && styles.virtualViewport,
            !windowed && !contained && !cards && 'overflow-x-auto overflow-y-hidden',
            (scrollStart || scrollEnd) && 'pb-4'
          )}
          containerRef={tableContainerRef}
          containerProps={viewportProps}
          style={{
            width: renderedTableWidth,
            minWidth: minWidth ? `max(100%, ${minWidth})` : '100%'
          }}
        >
          <DataGridTableHeader
            ref={headerRef}
            table={table}
            settingsLayout={settingsLayout}
            windowed={windowed}
            sticky={Boolean(windowed || contained)}
            loading={Boolean(loading)}
            lastVisibleColumnId={lastVisibleColumnId}
            columnVisibilityMenu={columnVisibilityMenu}
            getColumnPixelWidth={getColumnPixelWidth}
          />
          {windowed ? (
            <TableBody role={settingsLayout ? 'rowgroup' : undefined}>
              {virtualItems.map((item, position) => {
                const entry = entries.list[item.index]
                const gap = item.start - (virtualItems[position - 1]?.end ?? headerHeight)
                return (
                  <Fragment key={entry.key}>
                    <DataGridSpacerRow
                      height={gap}
                      colSpan={columnsCount}
                    />
                    {entry.kind === 'group'
                      ? renderGroupRow(entry.label, entry.count, item)
                      : renderRow(entry.row, item, item.index)}
                  </Fragment>
                )
              })}
              <DataGridSpacerRow
                height={virtualRows.getTotalSize() + headerHeight - (virtualItems.at(-1)?.end ?? headerHeight)}
                colSpan={columnsCount}
              />
              {moreRows}
            </TableBody>
          ) : null}
          {windowed
            ? null
            : Array.from(rowGroups, ([label, groupRows]) => (
                <TableBody
                  key={label ?? ''}
                  role={settingsLayout ? 'rowgroup' : undefined}
                  aria-label={label}
                  className={label ? 'border-t border-surface-border/40 first-of-type:border-t-0' : undefined}
                >
                  {label ? renderGroupRow(label, groupRows.length) : null}
                  {loading
                    ? Array.from({ length: label ? groupRows.length : (loading.rowCount ?? 6) }).map((_, rowIndex) =>
                        skeletonRow(rowIndex)
                      )
                    : groupRows.map(row => renderRow(row, undefined, entries.indexById.get(row.id) ?? -1))}
                </TableBody>
              ))}
          {!windowed && moreRows ? <TableBody>{moreRows}</TableBody> : null}
        </Table>
      </div>
      {windowed && fillPage && virtualized ? (
        <DataGridScrollControls
          virtualizer={virtualRows}
          label={virtualized.label}
          headerHeight={headerHeight}
        />
      ) : null}
      {loadMore && !loading && !isEmpty ? (
        <DataGridLoadMoreFooter
          loadMore={loadMore}
          loadedCount={rows.length}
          autoLoad={!windowed && !contained}
        />
      ) : null}
      {!loadMore && !loading && !isEmpty && table.getPageCount() <= 1 ? (
        <DataGridFilteredFooter
          count={rows.length}
          total={unfilteredCount}
        />
      ) : null}
      {isEmpty ? (emptyState ?? <DataGridEmptyState />) : null}
      {rowContextMenu && sheet && sheetRow ? (
        <DataGridRowSheet
          title={rowTitle(sheetRow)}
          open={sheet.open}
          onOpenChange={open => setSheet(current => (current && !open ? { ...current, open } : current))}
        >
          {rowContextMenu(sheetRow)}
        </DataGridRowSheet>
      ) : null}
    </div>
  )
  return (
    <DataGridCellContext value>
      {panel}
      {cards && viewOptionsHost
        ? createPortal(
            <DataGridViewOptions
              table={table}
              disabled={Boolean(loading)}
            />,
            viewOptionsHost
          )
        : null}
    </DataGridCellContext>
  )
}
