'use client'

import { useContext, useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { ContextMenuSeparator } from '@/components/ui/context-menu'
import { cn } from '@/lib/utils'
import { useActionsWait } from '@/shared/ui/actions-wait'
import { SidePanelPresence } from '@/shared/ui/side-panel'
import { rankSearchItems, useGridSearchRows } from '@/shared/ui/workspace-search/search-context'
import { DataGridBulkActionsContext, DataGridBulkMenuItems } from './data-grid-bulk-actions'
import { DataGridColumnVisibilityMenu } from './data-grid-column-visibility'
import { DataGridDetails, type DataGridRowDetails } from './data-grid-details'
import { DataGridSelectionSlot } from './data-grid-selection-bar'
import { getCompactSlot } from './data-grid-slots'
import { DataGridTable } from './data-grid-table'
import styles from './data-grid-table.module.css'
import { useDataGridTable } from './use-data-grid-table'
import type { DataGridColumnDef, DataGridRow } from './data-grid-features'
import type { DataGridLoadMore } from './data-grid-load-more'
import type { CellData, OnChangeFn, Row, RowData, SortingState, TableFeatures } from '@tanstack/react-table'

declare module '@tanstack/react-table' {
  interface ColumnMeta<
    in out TFeatures extends TableFeatures,
    in out TData extends RowData,
    TValue extends CellData = CellData
  > {
    /** The name of the column in cards, row details and menus. A text `header` is the name already; null leaves it out. */
    label?: string | null
    cellContentClassName?: string
    /** A title opts the grid into a settings layout at narrow content widths. */
    compactSlot?: 'title' | 'control' | 'details' | 'sort' | 'status'
    showCompactLabel?: boolean
    /** Phone placement: the row's title, a muted line under it, the end of the first line, or left out. */
    mobile?: 'title' | 'subtitle' | 'trailing' | 'hidden'
    /**
     * Numbers and sizes right-align with tabular figures; IDs are monospaced and muted; times, statuses and
     * tags keep to one line. Render them with `DataGridTime`, `DataGridStatus`, `DataGridTags` and `DataGridId`.
     */
    kind?: 'text' | 'number' | 'bytes' | 'id' | 'time' | 'status' | 'tags'
    /** False for short text that stays at its size, and leaves the spare width of a wide list to the other columns. */
    grow?: false
    skeleton?: DataGridCellSkeleton
    /** False where a section of the details beside the list says the same and more. */
    details?: false
    rowQuickAction?: (row: Row<TFeatures, TData>) => ReactNode
  }
}

export type DataGridCellSkeleton =
  | {
      kind: 'text'
      width?: string
      /** For a cell with an icon tile in front of its text. */
      tile?: boolean
    }
  | {
      kind: 'stacked'
      /** For a cell with an icon tile in front of its lines. */
      tile?: boolean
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

export type DataGridRowActivation<TData extends RowData> = {
  getLabel: (row: TData) => string
  onActivate: (row: TData) => void
  /** The row whose details are open beside the grid; marked as the current row. */
  activeId?: string
}

export type DataGridRowFocus = {
  id: string
  selector?: string
  onComplete?: (found: boolean) => void
}

export type DataGridProps<TData extends RowData> = {
  columns: DataGridColumnDef<TData>[]
  data: TData[]
  totalItems?: number
  pageIndex?: number
  pageSize?: number
  getRowId: (row: TData) => string
  /** Group rows by label. Supplied rows also determine the groups and placeholder counts during loading. */
  getRowGroupLabel?: (row: TData) => string
  onPageIndexChange?: (pageIndex: number) => void
  sorting?: SortingState
  onSortingChange?: OnChangeFn<SortingState>
  selection?: DataGridSelectionState
  emptyState?: ReactNode
  minWidth?: string
  /** The row's own actions. While it is one of several selected rows, the bulk actions of the workspace come first. */
  rowContextMenu?: (row: DataGridRow<TData>) => ReactNode
  rowQuickAction?: (row: DataGridRow<TData>) => ReactNode
  rowActivation?: DataGridRowActivation<TData>
  /** Large screens show a row beside the list first. The title of the row links to its page, if it has one. */
  rowDetails?: DataGridRowDetails<TData>
  virtualized?: { label: string; resetKey?: string; fillPage?: boolean }
  focusRow?: DataGridRowFocus
  className?: string
  loading?: boolean | DataGridLoadingState
  /**
   * The rows are from an earlier visit. They can be read and opened, and their actions wait for the new ones. A page
   * says it once with `ActionsWait` around everything it shows; this is for a list that waits for a read of its own.
   */
  outdated?: boolean
  /** A growing list: the next page loads near the end of the rows, with a button and retry as the fallback. */
  loadMore?: DataGridLoadMore
  /**
   * The page's main grid: as tall as its rows up to the bottom of the screen, then its rows scroll inside the
   * panel. It never stretches past its rows. Implied by `virtualized.fillPage`.
   */
  fillPage?: boolean
  /** The row count before search and filters, for the "3 of 12" footer while they narrow the list. */
  unfilteredCount?: number
}

/** Shows the actions of a row where they will be, and lets nobody use them yet. */
const waiting =
  <TRow,>(actions: (row: TRow) => ReactNode) =>
  (row: TRow) => {
    const content = actions(row)
    return content ? (
      <div
        inert
        className='opacity-50'
      >
        {content}
      </div>
    ) : null
  }

export function DataGrid<TData extends RowData>({
  columns,
  data,
  totalItems = data.length,
  pageIndex = 0,
  pageSize = Math.max(data.length, 1),
  getRowId,
  getRowGroupLabel,
  sorting = [],
  onSortingChange,
  selection: givenSelection,
  emptyState,
  minWidth,
  rowContextMenu: givenContextMenu,
  rowQuickAction: givenQuickAction,
  rowActivation,
  rowDetails,
  virtualized,
  focusRow,
  className,
  loading = false,
  outdated: ownOutdated = false,
  loadMore,
  fillPage = virtualized?.fillPage ?? false,
  unfilteredCount
}: DataGridProps<TData>) {
  'use no memo'

  const t = useTranslations('sharedUi.dataGrid')
  const [searchFocus, setSearchFocus] = useState<DataGridRowFocus>()
  const pageWaits = useActionsWait()
  const outdated = ownOutdated || pageWaits
  const selection = givenSelection && outdated ? { ...givenSelection, disabled: true } : givenSelection
  const rowContextMenu = givenContextMenu && outdated ? waiting(givenContextMenu) : givenContextMenu
  const rowQuickAction = givenQuickAction && outdated ? waiting(givenQuickAction) : givenQuickAction
  const loadingState = loading === true ? {} : loading || undefined
  const bulkActions = useContext(DataGridBulkActionsContext)
  // A selection may hold rows that a filter hides. The bulk actions of a grid work on the rows it shows.
  const selectedRows =
    selection && bulkActions.length > 0 ? data.filter(row => selection.selectedIds.has(getRowId(row))).length : 0
  const rowMenu =
    rowContextMenu &&
    ((row: DataGridRow<TData>) => {
      const menu = rowContextMenu(row)
      if (selectedRows < 2 || !selection?.selectedIds.has(row.id)) return menu
      return (
        <>
          <DataGridBulkMenuItems actions={bulkActions} />
          {menu ? <ContextMenuSeparator /> : null}
          {menu}
        </>
      )
    })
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
    selection,
    selectAllLabel: virtualized ? t('selectAllMatching') : undefined,
    rowContextMenu,
    rowQuickAction,
    loadingState
  })
  const settingsLayout = table.getAllLeafColumns().some(column => getCompactSlot(column.columnDef.meta) === 'title')
  const columnVisibilityMenu = showColumnVisibilityControl ? (
    <DataGridColumnVisibilityMenu
      table={table}
      disabled={Boolean(loading)}
    />
  ) : null

  useGridSearchRows(query => {
    if (loading) return []
    const visible = table.getVisibleLeafColumns()
    const titleColumn = visible.find(column => getCompactSlot(column.columnDef.meta) === 'title')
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

  const details = loading ? undefined : rowDetails?.state
  const detailsRow = details?.openId ? table.getRowModel().rowsById[details.openId] : undefined
  const closeDetails = () => {
    if (document.activeElement?.closest('[data-slot="data-grid-details"]')) {
      tableContainerRef.current?.querySelector<HTMLElement>('tr[aria-current="true"]')?.focus({ preventScroll: true })
    }
    details?.close()
  }

  return (
    <div
      data-slot='data-grid'
      aria-busy={Boolean(loading)}
      className={cn('relative grid min-w-0 gap-3', settingsLayout && styles.settingsFrame, className)}
    >
      <DataGridTable
        table={table}
        settingsLayout={settingsLayout}
        tableContainerRef={tableContainerRef}
        scrollStart={scrollStart}
        scrollEnd={scrollEnd}
        renderedTableWidth={renderedTableWidth}
        minWidth={minWidth}
        getColumnPixelWidth={getColumnPixelWidth}
        lastVisibleColumnId={lastVisibleColumnId}
        columnVisibilityMenu={columnVisibilityMenu}
        selection={selection}
        getRowId={getRowId}
        getRowGroupLabel={getRowGroupLabel}
        emptyState={emptyState}
        rowContextMenu={rowMenu}
        rowActivation={rowActivation}
        details={details && { openId: detailsRow?.id, open: details.open, close: closeDetails }}
        virtualized={virtualized}
        focusRow={searchFocus ?? focusRow}
        onContextMenuRow={selectRowForContextMenu}
        loading={loadingState}
        loadMore={loadMore}
        fillPage={fillPage}
        unfilteredCount={unfilteredCount}
      />
      {selection && data.length > 0 ? <DataGridSelectionSlot /> : null}
      {rowDetails ? (
        <SidePanelPresence ready={Boolean(details)}>
          {details && detailsRow ? (
            <DataGridDetails
              row={detailsRow}
              details={{ ...rowDetails, state: details }}
              quickAction={rowQuickAction?.(detailsRow)}
              menu={rowDetails.menu ? rowDetails.menu(detailsRow.original) : rowContextMenu?.(detailsRow)}
              onClose={closeDetails}
            />
          ) : null}
        </SidePanelPresence>
      ) : null}
    </div>
  )
}
