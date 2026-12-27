import { useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import {
  functionalUpdate,
  useTable,
  type ColumnSizingState,
  type ColumnVisibilityState,
  type OnChangeFn,
  type RowData,
  type SortingState
} from '@tanstack/react-table'
import { defaultColumnSize, growColumns, maxColumnSize } from './data-grid-column-widths'
import { loadingSelectionColumn, rowMenuColumn, selectionColumn, spacerColumn } from './data-grid-columns'
import { dataGridFeatures, type DataGridColumnDef, type DataGridRow } from './data-grid-features'
import type { DataGridLoadingState, DataGridSelectionState } from './data-grid'

const allColumns: ColumnVisibilityState = {}

type UseDataGridTableInput<TData extends RowData> = {
  columns: DataGridColumnDef<TData>[]
  data: TData[]
  totalItems: number
  pageIndex: number
  pageSize: number
  getRowId: (row: TData) => string
  sorting: SortingState
  onSortingChange?: OnChangeFn<SortingState>
  columnVisibility?: ColumnVisibilityState
  onColumnVisibilityChange?: OnChangeFn<ColumnVisibilityState>
  selection?: DataGridSelectionState
  selectAllLabel?: string
  rowContextMenu?: (row: DataGridRow<TData>) => ReactNode
  rowQuickAction?: (row: DataGridRow<TData>) => ReactNode
  loadingState?: DataGridLoadingState
}

export const useDataGridTable = <TData extends RowData>({
  columns,
  data,
  totalItems,
  pageIndex,
  pageSize,
  getRowId,
  sorting,
  onSortingChange,
  columnVisibility,
  onColumnVisibilityChange,
  selection,
  selectAllLabel,
  rowContextMenu,
  rowQuickAction,
  loadingState
}: UseDataGridTableInput<TData>) => {
  const lastSelectedIdRef = useRef<string | null>(null)
  const tableContainerRef = useRef<HTMLDivElement | null>(null)
  const [internalSorting, setInternalSorting] = useState<SortingState>(sorting)
  const [internalColumnVisibility, setInternalColumnVisibility] = useState<ColumnVisibilityState>(
    columnVisibility ?? {}
  )
  const [chosenSizing, setChosenSizing] = useState<ColumnSizingState>({})
  const [containerWidth, setContainerWidth] = useState(0)
  const [scrollStart, setScrollStart] = useState(false)
  const [scrollEnd, setScrollEnd] = useState(false)
  const resolvedSorting = onSortingChange ? sorting : internalSorting
  const resolvedColumnVisibility = onColumnVisibilityChange
    ? (columnVisibility ?? allColumns)
    : internalColumnVisibility
  const hasSelection = Boolean(selection)
  const resolvedColumns = useMemo(
    () => [
      ...(hasSelection || loadingState?.selectable
        ? [hasSelection ? selectionColumn<TData>() : loadingSelectionColumn<TData>()]
        : []),
      ...columns,
      spacerColumn<TData>(),
      ...(rowContextMenu || loadingState?.rowMenu ? [rowMenuColumn<TData>(rowQuickAction)] : [])
    ],
    [columns, hasSelection, loadingState?.rowMenu, loadingState?.selectable, rowContextMenu, rowQuickAction]
  )

  const showColumnVisibilityControl = columns.length > 1 && columns.some(column => column.enableHiding !== false)
  // Without a row menu, the spacer ends the table and holds the menu that chooses the columns.
  const spacerMinWidth = showColumnVisibilityControl && !(rowContextMenu || loadingState?.rowMenu) ? 48 : 0
  const columnSizing = useMemo(
    () =>
      containerWidth > 0
        ? growColumns(resolvedColumns, resolvedColumnVisibility, chosenSizing, containerWidth - spacerMinWidth)
        : chosenSizing,
    [resolvedColumns, resolvedColumnVisibility, chosenSizing, containerWidth, spacerMinWidth]
  )

  useEffect(() => {
    const node = tableContainerRef.current
    if (!node) return

    const updateScrollEdges = () => {
      const offset = Math.abs(node.scrollLeft)
      setScrollStart(offset > 1)
      setScrollEnd(node.scrollWidth - node.clientWidth - offset > 1)
    }
    const updateContainerLayout = () => {
      setContainerWidth(node.clientWidth)
      updateScrollEdges()
    }
    node.addEventListener('scroll', updateScrollEdges, { passive: true })
    updateContainerLayout()

    const resizeObserver = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(updateContainerLayout)
    resizeObserver?.observe(node)
    if (node.firstElementChild) resizeObserver?.observe(node.firstElementChild)
    return () => {
      resizeObserver?.disconnect()
      node.removeEventListener('scroll', updateScrollEdges)
    }
  }, [])

  const handleSortingChange: OnChangeFn<SortingState> = updater => {
    if (onSortingChange) onSortingChange(updater)
    else setInternalSorting(updater)
  }
  const handleColumnVisibilityChange: OnChangeFn<ColumnVisibilityState> = updater => {
    if (onColumnVisibilityChange) onColumnVisibilityChange(updater)
    else setInternalColumnVisibility(current => functionalUpdate(updater, current))
  }

  const table = useTable({
    features: dataGridFeatures,
    data,
    columns: resolvedColumns,
    meta: { gridSelection: selection ? { selection, lastSelectedIdRef, selectAllLabel } : undefined },
    defaultColumn: {
      minSize: 72,
      size: defaultColumnSize,
      maxSize: maxColumnSize
    },
    getRowId,
    manualPagination: true,
    manualSorting: Boolean(onSortingChange),
    enableSortingRemoval: false,
    enableColumnResizing: true,
    columnResizeMode: 'onChange',
    pageCount: Math.max(Math.ceil(totalItems / pageSize), 1),
    state: {
      pagination: { pageIndex, pageSize },
      sorting: resolvedSorting,
      columnVisibility: resolvedColumnVisibility,
      columnSizing
    },
    onSortingChange: handleSortingChange,
    onColumnVisibilityChange: handleColumnVisibilityChange,
    // The first resize also keeps the width that the other columns have, so they stay put under the pointer.
    onColumnSizingChange: updater => setChosenSizing(functionalUpdate(updater, columnSizing))
  })

  const visibleColumns = table.getVisibleLeafColumns()
  const fixedTableWidth = visibleColumns
    .filter(column => column.id !== '__spacer')
    .reduce((total, column) => total + column.getSize(), 0)
  const spacerWidth = Math.max(containerWidth - fixedTableWidth, spacerMinWidth)
  const renderedTableWidth = fixedTableWidth + spacerWidth
  const getColumnPixelWidth = (column: (typeof visibleColumns)[number]) =>
    column.id === '__spacer' ? spacerWidth : column.getSize()
  const lastVisibleColumnId = visibleColumns[visibleColumns.length - 1]?.id

  const selectRowForContextMenu = (row: DataGridRow<TData>) => {
    if (!selection) return

    const rowId = getRowId(row.original)
    if (selection.selectedIds.has(rowId) || selection.canSelectId?.(rowId) === false) return

    lastSelectedIdRef.current = rowId
    selection.onSelectedIdsChange(new Set([rowId]))
  }

  return {
    getColumnPixelWidth,
    scrollStart,
    scrollEnd,
    lastVisibleColumnId,
    renderedTableWidth,
    selectRowForContextMenu,
    showColumnVisibilityControl,
    table,
    tableContainerRef
  }
}
