import {
  Fragment,
  memo,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type HTMLAttributes,
  type MouseEvent,
  type ReactNode,
  type RefObject
} from 'react'
import { IconChevronDown, IconChevronUp } from '@tabler/icons-react'
import { flexRender, type Cell, type Row, type Table as ReactTable } from '@tanstack/react-table'
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from '@/components/ui/context-menu'
import { Skeleton } from '@/components/ui/skeleton'
import { panelSurfaceClassName } from '@/components/ui/surface'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { cn } from '@/lib/utils'
import { useCoarsePointer } from '@/shared/ui/use-coarse-pointer'
import { useListVirtualizer } from '@/shared/ui/use-list-virtualizer'
import { useRegisterClearSelection } from './data-grid-clear-selection'
import { DataGridColumnResize } from './data-grid-column-resize'
import { DataGridEmptyState, DataGridEmptyContext } from './data-grid-empty-state'
import { DataGridFilteredFooter } from './data-grid-filtered-footer'
import { DataGridLoadMoreFooter, type DataGridLoadMore } from './data-grid-load-more'
import { DataGridRowSheet } from './data-grid-row-sheet'
import { DataGridScrollControls } from './data-grid-scroll-controls'
import { getCompactSlot } from './data-grid-slots'
import styles from './data-grid-table.module.css'
import { DataGridTouchSelection } from './data-grid-touch-selection'
import { useGridDensity, type DataGridDensity } from './use-grid-density'
import type {
  DataGridCellSkeleton,
  DataGridLoadingState,
  DataGridProps,
  DataGridRowActivation,
  DataGridRowFocus,
  DataGridSelectionState
} from './data-grid'

type DataGridTableProps<TData> = {
  fillPage?: boolean
  density?: DataGridDensity
  unfilteredCount?: number
  loadMore?: DataGridLoadMore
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

const columnPaddingClass = (columnId: string, rowMenuClassName: string) => {
  if (columnId === '__select' || columnId === '__spacer') return 'px-0'
  return columnId === '__row_menu' ? rowMenuClassName : 'px-4'
}

const nextOpenMenuId = (current: string | undefined, rowId: string, open: boolean) => {
  if (open) return rowId
  return current === rowId ? undefined : current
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

/**
 * Rows without an activation handler open their title link when the empty part of the row is clicked,
 * so the whole row is a target. Selecting text or modifier clicks are left alone.
 */
const openTitleLink = (event: MouseEvent<HTMLTableRowElement>) => {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
  if (window.getSelection()?.toString()) return
  const links = event.currentTarget.querySelectorAll<HTMLAnchorElement>('[data-grid-title] a[href]')
  if (links.length === 1) links[0].click()
}

const isNestedInteractiveTarget = (target: EventTarget | null, row: HTMLTableRowElement) => {
  if (!(target instanceof Element) || target === row) return false
  const interactiveTarget = target.closest(interactiveRowTargetSelector)
  return interactiveTarget !== null && interactiveTarget !== row
}

type DataGridRowCellsProps<TData> = {
  cells: Cell<TData, unknown>[]
  titleColumnId: string | undefined
  settingsLayout: boolean
  getColumnPixelWidth: (column: Cell<TData, unknown>['column']) => number
  /** Column widths, so a resize redraws rows while a stable width function doesn't have to be. */
  widthsKey: string
  /** What the row's checkbox shows: its own state and whether the selection is locked or full. */
  selectionKey: string
}

/**
 * A row's cells, redrawn only when the row's data, its columns, their widths or its own selection change, so selecting
 * one row or polling a list leaves the other rows alone.
 */
const DataGridRowCellsBase = <TData,>({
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
            {cell.column.columnDef.meta?.label &&
            ['details', 'status'].includes(getCompactSlot(cell.column.columnDef.meta) ?? '') ? (
              <span
                className={cn(
                  cell.column.columnDef.meta.showCompactLabel ? 'me-1 text-xs text-foreground-muted' : 'sr-only',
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
    </>
  )
}

/**
 * Cells match when they show the same row data through the same columns. A poll that changes one row rebuilds every
 * TanStack row object, but TanStack Query keeps unchanged rows identical, so only the changed row redraws.
 */
const sameCells = <TData,>(previous: Cell<TData, unknown>[], next: Cell<TData, unknown>[]) =>
  previous === next ||
  (previous.length === next.length &&
    previous.every(
      (cell, index) =>
        cell.row.original === next[index]?.row.original && cell.column.columnDef === next[index]?.column.columnDef
    ))

const DataGridRowCells = memo(
  DataGridRowCellsBase,
  (previous, next) =>
    sameCells(previous.cells, next.cells) &&
    previous.titleColumnId === next.titleColumnId &&
    previous.settingsLayout === next.settingsLayout &&
    previous.widthsKey === next.widthsKey &&
    previous.selectionKey === next.selectionKey
) as typeof DataGridRowCellsBase

type GridEntry<TData> =
  { kind: 'group'; key: string; label: string; count: number } | { kind: 'row'; key: string; row: Row<TData> }

const flattenRowGroups = <TData,>(rows: Row<TData>[], getLabel: ((row: TData) => string) | undefined) => {
  const list: GridEntry<TData>[] = []
  const indexById = new Map<string, number>()
  if (!getLabel) {
    rows.forEach((row, index) => {
      list.push({ kind: 'row', key: row.id, row })
      indexById.set(row.id, index)
    })
    return { list, indexById }
  }
  const groups = new Map<string, Row<TData>[]>()
  for (const row of rows) {
    const label = getLabel(row.original)
    const group = groups.get(label)
    if (group) group.push(row)
    else groups.set(label, [row])
  }
  // Groups follow the order their first row appears in.
  for (const [label, groupRows] of groups) {
    list.push({ kind: 'group', key: `group:${label}`, label, count: groupRows.length })
    for (const row of groupRows) {
      indexById.set(row.id, list.length)
      list.push({ kind: 'row', key: row.id, row })
    }
  }
  return { list, indexById }
}

const estimateRowHeight = () => 64

/** Stands in for the touch selection bar while a selectable grid loads, so the rows below it keep their place. */
const placeholderSelection: DataGridSelectionState = {
  disabled: true,
  selectedIds: new Set(),
  onSelectedIdsChange: () => undefined
}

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
  loading,
  loadMore,
  fillPage,
  density: densityOverride,
  unfilteredCount
}: DataGridTableProps<TData>) => {
  'use no memo'

  // TanStack updates the row model in place while keeping the table instance stable.
  const rows = table.getRowModel().rows
  const isEmpty = !loading && rows.length === 0
  // A page-filling grid scrolls its rows inside the panel; with no rows, the panel shows its empty state instead.
  const contained = fillPage && !isEmpty
  const preferredDensity = useGridDensity()
  const density = densityOverride ?? preferredDensity
  // Group headers and rows share one flat list, so grouped grids can be windowed like flat ones.
  const entries = useMemo(() => flattenRowGroups(rows, getRowGroupLabel), [rows, getRowGroupLabel])
  const windowed = Boolean(virtualized && !loading && entries.list.length > 32)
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
  const resetKey = virtualized ? JSON.stringify([virtualized.resetKey, table.getState().sorting]) : undefined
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
  const canLoadMore = Boolean(loadMore?.hasMore && !loadMore.loading && !loadMore.failed)
  const onLoadMore = loadMore?.onLoadMore
  useEffect(() => {
    if (nearEnd && canLoadMore) onLoadMore?.()
  }, [nearEnd, canLoadMore, onLoadMore])
  // Rows that scroll inside the panel load the next page as their end nears, including when they don't fill it.
  useEffect(() => {
    const viewport = tableContainerRef.current
    if (windowed || !contained || !canLoadMore || !viewport) return
    const check = () => {
      if (viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight < 640) onLoadMore?.()
    }
    check()
    viewport.addEventListener('scroll', check, { passive: true })
    return () => viewport.removeEventListener('scroll', check)
  }, [windowed, contained, canLoadMore, onLoadMore, tableContainerRef])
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

  const settingsLayout = table.getAllLeafColumns().some(column => getCompactSlot(column.columnDef.meta) === 'title')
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
  // A loading grid that will offer selection takes the touch layout now, so columns and rows do not move on load.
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
  const sheetRow = sheet ? table.getRowModel().rowsById[sheet.id] : undefined
  const rowTitle = (row: Row<TData>) => {
    const value = titleColumnId ? row.getValue(titleColumnId) : undefined
    return rowActivation?.getLabel(row.original) ?? (typeof value === 'string' && value ? value : 'Row actions')
  }
  const cancelLongPress = () => window.clearTimeout(longPress.current.timer)
  const rowGroups = new Map<string | undefined, Row<TData>[]>()
  if (getRowGroupLabel && rows.length > 0) {
    let label: string | undefined
    for (const entry of entries.list) {
      if (entry.kind === 'group') {
        label = entry.label
        rowGroups.set(label, [])
      } else {
        rowGroups.get(label)?.push(entry.row)
      }
    }
  } else {
    rowGroups.set(undefined, rows)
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

  const renderRow = (row: Row<TData>, item: GridVirtualItem | undefined, rowIndex: number) => {
    // Every row takes focus for keyboard movement; only activatable rows are tab stops.
    const tabIndex = rowActivation ? 0 : -1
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
        aria-current={rowActivation?.activeId === getRowId(row.original) || undefined}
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
        onClick={event => {
          if (isNestedInteractiveTarget(event.target, event.currentTarget)) return
          if (longPress.current.fired) {
            longPress.current.fired = false
            event.preventDefault()
            return
          }
          if (touchSelection && selecting) {
            toggleSelected(row.id)
            return
          }
          if (rowActivation) {
            rowActivation.onActivate(row.original)
            return
          }
          openTitleLink(event)
        }}
        onContextMenu={event => {
          // A right-click selects the row so its menu can act on it; on touch the sheet opens without selecting.
          if (!coarsePointer) onContextMenuRow(row)
          if (!coarsePointer || !rowContextMenu) return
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
            focusEntry(index, 1)
          } else if (event.key === 'ArrowUp' || event.key === 'k') {
            event.preventDefault()
            focusEntry(index, -1)
          } else if (event.key === 'x' && selection) {
            event.preventDefault()
            toggleSelected(row.id)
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
        <DataGridRowCells
          cells={row.getVisibleCells()}
          titleColumnId={titleColumnId}
          settingsLayout={settingsLayout}
          getColumnPixelWidth={getColumnPixelWidth}
          widthsKey={widthsKey}
          selectionKey={rowSelectionKey(row.id)}
        />
      </TableRow>
    )

    const content =
      rowContextMenu && !coarsePointer ? (
        <ContextMenu
          key={row.id}
          onOpenChange={
            virtualized
              ? open => {
                  setMenuId(current => nextOpenMenuId(current, row.id, open))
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
            className='ms-2 inline-flex min-w-5 items-center justify-center rounded-full bg-control px-1.5 py-px text-[0.6875rem] leading-4 tabular-nums text-foreground-muted'
          >
            {count.toLocaleString()}
          </span>
        )}
      </TableHead>
    </TableRow>
  )

  const renderSkeletonRow = (rowIndex: number, testId = 'data-grid-skeleton-row') => (
    <TableRow
      key={rowIndex}
      role={settingsLayout ? 'row' : undefined}
      aria-hidden='true'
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
  // The next page's placeholders sit at the end of the list, inside the panel, where its rows will appear.
  const loadingMore = Boolean(loadMore?.loading && !loading && !isEmpty)
  const moreRows = loadingMore
    ? Array.from({ length: 3 }, (_, index) => renderSkeletonRow(rows.length + index, 'data-grid-more-row'))
    : null

  // A scrolling viewport is focusable so keyboards can scroll it; a page-filling one is sized by the page rules.
  const viewportProps: (HTMLAttributes<HTMLDivElement> & { 'data-grid-viewport'?: 'fill' }) | undefined =
    windowed || contained
      ? {
          role: virtualized?.label ? 'region' : undefined,
          'aria-label': virtualized?.label,
          'data-grid-viewport': contained ? 'fill' : undefined,
          tabIndex: 0,
          style: { scrollPaddingTop: headerHeight }
        }
      : undefined

  return (
    <div
      data-slot='data-grid-panel'
      data-selecting={selecting || undefined}
      data-touch-select={touchSelection || touchSelectionPlaceholder ? '' : undefined}
      data-density={density}
      className={cn(panelSurfaceClassName, styles.panel, 'grid min-w-0 p-1')}
    >
      {touchSelection && !loading && !isEmpty ? (
        <DataGridTouchSelection
          selection={touchSelection}
          selecting={selecting}
          selectableIds={rows.map(row => row.id).filter(id => touchSelection.canSelectId?.(id) !== false)}
          onSelectingChange={setSelectMode}
        />
      ) : null}
      {touchSelectionPlaceholder ? (
        <DataGridTouchSelection
          selection={placeholderSelection}
          selecting={false}
          selectableIds={[]}
          onSelectingChange={setSelectMode}
        />
      ) : null}
      <div
        className={cn(styles.scrollFrame, settingsLayout && styles.settingsFrame)}
        data-scroll-start={scrollStart || undefined}
        data-scroll-end={scrollEnd || undefined}
      >
        <Table
          role={settingsLayout ? 'table' : undefined}
          aria-rowcount={windowed ? entries.list.length + headerGroups.length : undefined}
          className={cn('table-fixed', settingsLayout && styles.settings)}
          containerClassName={cn(
            windowed && styles.virtualViewport,
            !windowed && !contained && 'overflow-x-auto overflow-y-hidden',
            (scrollStart || scrollEnd) && 'pb-4'
          )}
          containerRef={tableContainerRef}
          containerProps={viewportProps}
          style={{
            width: renderedTableWidth,
            minWidth: minWidth ? `max(100%, ${minWidth})` : '100%'
          }}
        >
          <TableHeader
            ref={headerRef}
            role={settingsLayout ? 'rowgroup' : undefined}
            className={cn(
              '[&_tr]:border-b [&_tr]:border-surface-border/50',
              (windowed || contained) && 'sticky top-0 z-[2] bg-surface-editor'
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
                        renderSkeletonRow(rowIndex)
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
}
