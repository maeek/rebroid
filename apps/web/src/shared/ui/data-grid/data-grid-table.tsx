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
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from '@/components/ui/context-menu'
import { panelSurfaceClassName } from '@/components/ui/surface'
import { Table, TableBody, TableHead, TableRow } from '@/components/ui/table'
import { useCoarsePointer } from '@/hooks/use-coarse-pointer'
import { cn } from '@/lib/utils'
import { useListVirtualizer } from '@/shared/ui/use-list-virtualizer'
import { adjacentCard } from './adjacent-card'
import { DataGridCellContext } from './data-grid-cell-hint'
import { focusHiddenCellText } from './data-grid-cell-text'
import { DataGridCellTooltip } from './data-grid-cell-tooltip'
import { useRegisterClearSelection } from './data-grid-clear-selection'
import { DataGridRowMenuContext } from './data-grid-columns'
import { DataGridEmptyState, DataGridEmptyContext } from './data-grid-empty-state'
import { DataGridFilteredFooter } from './data-grid-filtered-footer'
import { DataGridLoadMoreFooter, type DataGridLoadMore } from './data-grid-load-more'
import { DataGridRowCells } from './data-grid-row-cells'
import { flattenRowGroups, groupRowsByLabel } from './data-grid-row-entries'
import { isNestedInteractiveTarget, isPlainClick, nextOpenMenuId, openTitleLink } from './data-grid-row-interactions'
import { DataGridRowSheet } from './data-grid-row-sheet'
import { DataGridScrollControls } from './data-grid-scroll-controls'
import { DataGridSkeletonRow } from './data-grid-skeleton-row'
import { getCompactSlot } from './data-grid-slots'
import { DataGridTableHeader } from './data-grid-table-header'
import styles from './data-grid-table.module.css'
import { DataGridTouchSelection } from './data-grid-touch-selection'
import { DataGridViewOptions } from './data-grid-view-options'
import { useGridDensity } from './use-grid-density'
import { useGridLoadMore } from './use-grid-load-more'
import { DataGridViewOptionsHost, useCardsShown } from './use-grid-view'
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
  /** Opens a row beside the list, in place of the page that its title links to. */
  details?: {
    openId?: string
    open: (id: string, options?: { focusPanel?: boolean }) => void
    close: () => void
  }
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
  const [selectMode, setSelectMode] = useState(false)
  const emptyContext = useContext(DataGridEmptyContext)
  const [pendingFocusId, setPendingFocusId] = useState<string>()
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

  useLayoutEffect(() => {
    if (!focusRow || loading || !requestedRowReady) return
    const row = tableContainerRef.current?.querySelector<HTMLElement>(`[data-grid-row-index="${requestedIndex}"]`)
    const target = focusRow.selector ? row?.querySelector<HTMLElement>(focusRow.selector) : row
    target?.focus({ preventScroll: true })
    target?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
    focusRow.onComplete?.(Boolean(target))
  }, [focusRow, loading, requestedIndex, requestedRowReady, tableContainerRef])

  useLayoutEffect(() => {
    if (!pendingFocusId) return
    const index = entries.indexById.get(pendingFocusId) ?? -1
    const element = tableContainerRef.current?.querySelector<HTMLElement>(`[data-grid-row-index="${index}"]`)
    if (!element) return
    element.focus({ preventScroll: true })
    element.scrollIntoView?.({ block: 'nearest' })
    setPendingFocusId(undefined)
  }, [pendingFocusId, entries, tableContainerRef, virtualItems])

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
  // On touch, a long press or Select starts selecting and further taps toggle rows, as in native lists.
  // The row menu opens from its ⋯ button as a bottom sheet there, so the long press is not shared with it.
  const coarsePointer = useCoarsePointer()
  const touchSelection = coarsePointer && selection && !selection.disabled ? selection : undefined
  // A loading grid that will offer selection takes the touch layout now, so its header does not change on load.
  const touchSelectionPlaceholder = Boolean(coarsePointer && loading && (selection || loading.selectable))
  const selecting = Boolean(selection?.selectedIds.size) || Boolean(touchSelection && selectMode)
  useRegisterClearSelection(
    selection
      ? () => {
          selection.onSelectedIdsChange(new Set())
          setSelectMode(false)
        }
      : undefined
  )
  const longPress = useRef<{ timer?: number; x: number; y: number; fired: boolean }>({ x: 0, y: 0, fired: false })
  const toggleSelected = (id: string) => {
    if (!selection || selection.disabled || selection.canSelectId?.(id) === false) return
    const next = new Set(selection.selectedIds)
    if (next.has(id)) next.delete(id)
    else if (next.size < (selection.maxSelected ?? Infinity)) next.add(id)
    else return
    selection.onSelectedIdsChange(next)
  }
  // Arrow keys and j/k move between rows, skipping group headers; rows outside a window scroll in first.
  const focusEntry = (fromIndex: number, step: 1 | -1) => {
    let index = fromIndex + step
    while (entries.list[index]?.kind === 'group') index += step
    const entry = entries.list[index]
    if (entry?.kind !== 'row') return
    const element = tableContainerRef.current?.querySelector<HTMLElement>(`[data-grid-row-index="${index}"]`)
    if (element) {
      element.focus({ preventScroll: true })
      element.scrollIntoView?.({ block: 'nearest' })
    } else if (windowed) {
      setPendingFocusId(entry.row.id)
      virtualRows.scrollToIndex(index)
    }
  }
  const focusCard = (from: HTMLElement, step: 1 | -1) => {
    const all = tableContainerRef.current?.querySelectorAll<HTMLElement>('[data-grid-row-index]') ?? []
    const card = adjacentCard([...all], from, step)
    card?.focus({ preventScroll: true })
    card?.scrollIntoView?.({ block: 'nearest' })
  }
  const sheetRow = sheet ? table.getRowModel().rowsById[sheet.id] : undefined
  const rowTitle = (row: DataGridRow<TData>) => {
    const value = titleColumnId ? row.getValue(titleColumnId) : undefined
    return typeof value === 'string' && value ? value : (rowActivation?.getLabel(row.original) ?? t('rowActions'))
  }
  const cancelLongPress = () => window.clearTimeout(longPress.current.timer)
  const rowGroups = groupRowsByLabel(entries.list, rows, Boolean(getRowGroupLabel))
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

  const renderRow = (row: DataGridRow<TData>, item: GridVirtualItem | undefined, rowIndex: number) => {
    // Every row takes focus for keyboard movement; only activatable rows are tab stops.
    const tabIndex = rowActivation ? 0 : -1
    // Nothing for a row without actions, which then has no menu button either.
    const menu = rowContextMenu?.(row)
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
        data-row-link={rowActivation ? undefined : ''}
        className={cn(
          'border-b-0 transition-none hover:bg-foreground/4',
          '[clip-path:inset(0_round_var(--shape-control))]',
          'data-[state=selected]:bg-primary/8',
          'data-[state=selected]:hover:bg-primary/12 dark:data-[state=selected]:bg-primary/10',
          'oled:data-[state=selected]:bg-primary/12 oled:data-[state=selected]:hover:bg-primary/16',
          'aria-[current=true]:bg-primary/8 aria-[current=true]:hover:bg-primary/12 dark:aria-[current=true]:bg-primary/10',
          'oled:aria-[current=true]:bg-primary/12 oled:aria-[current=true]:hover:bg-primary/16',
          rowActivation &&
            'cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
          !rowActivation && 'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring'
        )}
        data-state={selection?.selectedIds.has(getRowId(row.original)) ? 'selected' : undefined}
        aria-current={[rowActivation?.activeId, details?.openId].includes(row.id) || undefined}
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
        data-long-press={touchSelection ? '' : undefined}
        onPointerDown={
          touchSelection
            ? event => {
                longPress.current.fired = false
                if (event.pointerType !== 'touch') return
                if (isNestedInteractiveTarget(event.target, event.currentTarget)) return
                cancelLongPress()
                longPress.current.x = event.clientX
                longPress.current.y = event.clientY
                longPress.current.timer = window.setTimeout(() => {
                  longPress.current.fired = true
                  navigator.vibrate?.(10)
                  toggleSelected(row.id)
                }, 450)
              }
            : undefined
        }
        onPointerMove={
          touchSelection
            ? event => {
                const { x, y } = longPress.current
                if (Math.hypot(event.clientX - x, event.clientY - y) > 10) cancelLongPress()
              }
            : undefined
        }
        onPointerUp={touchSelection ? cancelLongPress : undefined}
        onPointerCancel={touchSelection ? cancelLongPress : undefined}
        onClickCapture={
          (touchSelection && selecting) || details
            ? event => {
                if (!touchSelection || !selecting) {
                  const link = event.target instanceof Element && event.target.closest('[data-grid-title] a[href]')
                  if (!link || !details || !event.currentTarget.contains(link) || !isPlainClick(event)) return
                  event.preventDefault()
                  event.stopPropagation()
                  // Enter on a link is a click without a pointer.
                  details.open(row.id, { focusPanel: event.detail === 0 })
                  return
                }
                // While selecting, the whole row is the target, so a tap on its link does not leave the list.
                const { target } = event
                // A dialog of a cell is outside the row, but its events pass through it.
                if (!(target instanceof Element) || !event.currentTarget.contains(target)) return
                if (target.closest('[data-select-cell], [data-row-menu-cell]')) return
                event.preventDefault()
                event.stopPropagation()
                if (longPress.current.fired) longPress.current.fired = false
                else toggleSelected(row.id)
              }
            : undefined
        }
        onClick={event => {
          if (isNestedInteractiveTarget(event.target, event.currentTarget)) return
          if (longPress.current.fired) {
            longPress.current.fired = false
            event.preventDefault()
            return
          }
          if (rowActivation) {
            rowActivation.onActivate(row.original)
            return
          }
          if (details) {
            if (isPlainClick(event) && !window.getSelection()?.toString()) details.open(row.id)
            return
          }
          openTitleLink(event)
        }}
        onKeyUp={event => {
          // The open details follow the row that an arrow key moved to, once the key is let go.
          if (!details?.openId || event.target !== event.currentTarget) return
          if (['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight', 'j', 'k'].includes(event.key)) details.open(row.id)
        }}
        onContextMenu={event => {
          // A right-click selects the row so its menu can act on it; on touch the sheet opens without selecting.
          if (!coarsePointer) onContextMenuRow(row)
          if (!coarsePointer || !menu) return
          // Touch: ⋯ opens the sheet; a long press selects where it can and opens the sheet where it can't.
          event.preventDefault()
          const fromMenu = event.target instanceof Element && event.target.closest('[data-row-menu-cell]')
          if (fromMenu || !touchSelection) setSheet({ id: row.id, open: true })
        }}
        onKeyDown={event => {
          if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return
          const target = event.target as HTMLElement
          if (target.closest('input, textarea, select, [contenteditable="true"], [role="menu"], [role="dialog"]'))
            return
          const onRow = target === event.currentTarget
          const index = entries.indexById.get(row.id) ?? -1
          if (event.key === 'ArrowDown' || event.key === 'j') {
            event.preventDefault()
            if (cards) focusCard(event.currentTarget, 1)
            else focusEntry(index, 1)
          } else if (event.key === 'ArrowUp' || event.key === 'k') {
            event.preventDefault()
            if (cards) focusCard(event.currentTarget, -1)
            else focusEntry(index, -1)
          } else if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
            // Sideways goes through what the row cuts off. Past that it goes to the next card, or scrolls the table.
            const step = event.key === 'ArrowRight' ? 1 : -1
            const shown = focusHiddenCellText(event.currentTarget, step)
            if (shown || cards) event.preventDefault()
            if (!shown && cards) focusEntry(index, step)
          } else if (event.key === 'x' && selection) {
            event.preventDefault()
            toggleSelected(row.id)
          } else if (event.key === 'Escape' && details?.openId) {
            event.preventDefault()
            event.stopPropagation()
            details.close()
          } else if (event.key === 'Escape' && (selection?.selectedIds.size || selectMode)) {
            event.preventDefault()
            event.stopPropagation()
            selection?.onSelectedIdsChange(new Set())
            setSelectMode(false)
          } else if (event.key === 'Escape' && emptyContext?.hasSearch) {
            // With nothing selected, the next Escape clears the search.
            event.preventDefault()
            event.stopPropagation()
            emptyContext.clearSearch()
          } else if (event.key === '/') {
            event.preventDefault()
            window.dispatchEvent(new CustomEvent('rebroid-open-workspace-search'))
          } else if (onRow && (event.key === 'Enter' || (event.key === ' ' && rowActivation))) {
            event.preventDefault()
            if (rowActivation) rowActivation.onActivate(row.original)
            else event.currentTarget.querySelector<HTMLElement>('[data-grid-title] a[href]')?.click()
          }
        }}
      >
        <DataGridRowMenuContext value={Boolean(menu)}>
          <DataGridRowCells
            cells={row.getVisibleCells()}
            titleColumnId={titleColumnId}
            settingsLayout={settingsLayout}
            getColumnPixelWidth={getColumnPixelWidth}
            widthsKey={widthsKey}
            selectionKey={rowSelectionKey(row.id)}
          />
        </DataGridRowMenuContext>
      </TableRow>
    )

    const content =
      rowContextMenu && !coarsePointer ? (
        <ContextMenu
          key={row.id}
          disabled={!menu}
          onOpenChange={
            virtualized
              ? open => {
                  setMenuId(current => nextOpenMenuId(current, row.id, open))
                }
              : undefined
          }
        >
          <ContextMenuTrigger asChild>{rowContent}</ContextMenuTrigger>
          <ContextMenuContent>{menu}</ContextMenuContent>
        </ContextMenu>
      ) : (
        rowContent
      )
    return content
  }
  const renderGroupHeader = (label: string, count: number | undefined, item?: GridVirtualItem) => (
    <TableRow
      key={`group:${label}`}
      ref={item ? virtualRows.measureElement : undefined}
      data-index={item?.index}
      aria-rowindex={item ? item.index + headerGroups.length + 1 : undefined}
      role={settingsLayout ? 'row' : undefined}
      className='border-b-0 hover:bg-transparent'
    >
      <TableHead
        role={settingsLayout ? 'rowheader' : undefined}
        scope='rowgroup'
        colSpan={columnsCount}
        className='h-auto px-4 pt-5 pb-1.5 text-xs font-medium tracking-wide text-foreground-muted touch:text-sm'
      >
        {label}
        {count === undefined || loading ? null : (
          <span
            aria-hidden
            className='ms-2 inline-flex min-w-5 items-center justify-center rounded-full bg-control px-1.5 py-px text-2xs leading-4 tabular-nums text-foreground-muted'
          >
            {count.toLocaleString()}
          </span>
        )}
      </TableHead>
    </TableRow>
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
      data-touch-select={touchSelection || touchSelectionPlaceholder ? '' : undefined}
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
        {settingsLayout && !isEmpty && (touchSelection || touchSelectionPlaceholder) ? (
          <DataGridTouchSelection
            selecting={selecting}
            disabled={
              !touchSelection || Boolean(loading) || !rows.some(row => touchSelection.canSelectId?.(row.id) !== false)
            }
            onSelect={() => setSelectMode(true)}
            onDone={() => {
              selection?.onSelectedIdsChange(new Set())
              setSelectMode(false)
            }}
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
                    {spacer(gap)}
                    {entry.kind === 'group'
                      ? renderGroupHeader(entry.label, entry.count, item)
                      : renderRow(entry.row, item, item.index)}
                  </Fragment>
                )
              })}
              {spacer(virtualRows.getTotalSize() + headerHeight - (virtualItems.at(-1)?.end ?? headerHeight))}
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
                  {label ? renderGroupHeader(label, groupRows.length) : null}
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
