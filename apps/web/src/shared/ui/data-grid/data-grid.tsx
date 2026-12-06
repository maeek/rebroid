'use client'

import { useContext, useState, type ReactNode } from 'react'
import {
  type ColumnDef,
  type OnChangeFn,
  type Row,
  type RowData,
  type SortingState,
  type VisibilityState
} from '@tanstack/react-table'
import { createPortal } from 'react-dom'
import { cn } from '@/lib/utils'
import { rankSearchItems, useGridSearchRows } from '@/shared/ui/workspace-search/search-context'
import { DataGridColumnVisibilityMenu } from './data-grid-column-visibility'
import { DataGridSelectionSlot } from './data-grid-selection-bar'
import { DataGridTable } from './data-grid-table'
import { DataGridColumnToolbarContext } from './data-grid-toolbar-context'
import { useDataGridTable } from './use-data-grid-table'

declare module '@tanstack/react-table' {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  interface ColumnMeta<TData extends RowData, TValue> {
    label?: string
    cellContentClassName?: string
    /** A title opts the grid into a settings layout at narrow content widths. */
    compactSlot?: 'title' | 'control' | 'details' | 'sort' | 'status'
    showCompactLabel?: boolean
    skeleton?: DataGridCellSkeleton
    rowQuickAction?: (row: Row<TData>) => ReactNode
  }
}

export type DataGridCellSkeleton =
  | { kind: 'text'; width?: string }
  | {
      kind: 'stacked'
      gap?: string
      primaryHeight?: string
      primaryWidth?: string
      secondaryHeight?: string
      secondaryWidth?: string
    }
  | { kind: 'badge'; width?: string }
  | { kind: 'custom'; render: (rowIndex: number) => ReactNode }

export type DataGridLoadingState = {
  rowCount?: number
  rowMenu?: boolean
  selectable?: boolean
}

export type DataGridSelectionState = {
  disabled?: boolean
  maxSelected?: number
  selectAllLimit?: number
  canSelectId?: (rowId: string) => boolean
  selectedIds: Set<string>
  onSelectedIdsChange: (selectedIds: Set<string>) => void
}

export type DataGridRowActivation<TData> = {
  getLabel: (row: TData) => string
  onActivate: (row: TData) => void
}

export type DataGridRowFocus = {
  id: string
  selector?: string
  onComplete?: (found: boolean) => void
}

export type DataGridProps<TData> = {
  columns: ColumnDef<TData>[]
  data: TData[]
  totalItems?: number
  pageIndex?: number
  pageSize?: number
  getRowId: (row: TData) => string
  /** Group rows by label. Supplied rows also determine the groups and placeholder counts during loading. */
  getRowGroupLabel?: (row: TData) => string
  onPageIndexChange?: (pageIndex: number) => void
  onPageSizeChange?: (pageSize: number) => void
  sorting?: SortingState
  onSortingChange?: OnChangeFn<SortingState>
  columnVisibility?: VisibilityState
  onColumnVisibilityChange?: OnChangeFn<VisibilityState>
  selection?: DataGridSelectionState
  emptyState?: ReactNode
  minWidth?: string
  rowContextMenu?: (row: Row<TData>) => ReactNode
  rowQuickAction?: (row: Row<TData>) => ReactNode
  rowActivation?: DataGridRowActivation<TData>
  virtualized?: { label: string; resetKey?: string; fillPage?: boolean }
  focusRow?: DataGridRowFocus
  className?: string
  loading?: boolean | DataGridLoadingState
}

export function DataGrid<TData>({
  columns,
  data,
  totalItems = data.length,
  pageIndex = 0,
  pageSize = Math.max(data.length, 1),
  getRowId,
  getRowGroupLabel,
  sorting = [],
  onSortingChange,
  columnVisibility,
  onColumnVisibilityChange,
  selection,
  emptyState,
  minWidth,
  rowContextMenu,
  rowQuickAction,
  rowActivation,
  virtualized,
  focusRow,
  className,
  loading = false
}: DataGridProps<TData>) {
  'use no memo'

  const columnToolbarTarget = useContext(DataGridColumnToolbarContext)
  const [searchFocus, setSearchFocus] = useState<DataGridRowFocus>()
  const columnsInToolbar = columnToolbarTarget !== undefined
  const loadingState = loading === true ? {} : loading || undefined
  const {
    getColumnPixelWidth,
    scrollStart,
    scrollEnd,
    lastVisibleColumnId,
    renderedTableWidth,
    selectRowForContextMenu,
    showColumnVisibilityControl,
    table,
    tableContainerRef
  } = useDataGridTable({
    data,
    columns,
    totalItems,
    pageIndex,
    pageSize,
    getRowId,
    sorting,
    onSortingChange,
    columnVisibility,
    onColumnVisibilityChange,
    selection,
    selectAllLabel: virtualized ? 'Select all matching rows' : undefined,
    rowContextMenu,
    rowQuickAction,
    loadingState
  })
  const columnVisibilityMenu =
    showColumnVisibilityControl && (!loading || columnsInToolbar) ? (
      <DataGridColumnVisibilityMenu
        table={table}
        disabled={Boolean(loading)}
      />
    ) : null

  useGridSearchRows(query => {
    if (loading) return []
    const visible = table.getVisibleLeafColumns()
    const titleColumn = visible.find(column => column.columnDef.meta?.compactSlot === 'title')
    function* searchRows() {
      for (const row of table.getRowModel().rows) {
        const text = (value: unknown) => (typeof value === 'string' || typeof value === 'number' ? String(value) : '')
        const fields = visible.map(column => text(row.getValue(column.id))).filter(Boolean)
        const title =
          (titleColumn && text(row.getValue(titleColumn.id))) ||
          rowActivation?.getLabel(row.original) ||
          fields[0] ||
          row.id
        yield {
          key: row.id,
          title,
          detail:
            fields
              .filter(value => value !== title)
              .slice(0, 2)
              .join(' · ') ||
            virtualized?.label ||
            '',
          keywords: [row.id, ...fields].join(' '),
          open: () => setSearchFocus({ id: row.id, onComplete: () => setSearchFocus(undefined) })
        }
      }
    }
    return rankSearchItems(searchRows(), query)
  })

  return (
    <div
      aria-busy={Boolean(loading)}
      className={cn('grid min-w-0 gap-3', className)}
    >
      {columnToolbarTarget && columnVisibilityMenu ? createPortal(columnVisibilityMenu, columnToolbarTarget) : null}
      {(selection && (data.length > 0 || loadingState)) || loadingState?.selectable ? <DataGridSelectionSlot /> : null}
      <DataGridTable
        table={table}
        tableContainerRef={tableContainerRef}
        scrollStart={scrollStart}
        scrollEnd={scrollEnd}
        renderedTableWidth={renderedTableWidth}
        minWidth={minWidth}
        getColumnPixelWidth={getColumnPixelWidth}
        lastVisibleColumnId={lastVisibleColumnId}
        columnVisibilityMenu={columnsInToolbar ? null : columnVisibilityMenu}
        selection={selection}
        getRowId={getRowId}
        getRowGroupLabel={getRowGroupLabel}
        emptyState={emptyState}
        rowContextMenu={rowContextMenu}
        rowActivation={rowActivation}
        virtualized={virtualized}
        focusRow={searchFocus ?? focusRow}
        onContextMenuRow={selectRowForContextMenu}
        loading={loadingState}
      />
    </div>
  )
}
