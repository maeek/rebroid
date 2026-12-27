import {
  columnResizingFeature,
  columnSizingFeature,
  columnVisibilityFeature,
  createSortedRowModel,
  rowPaginationFeature,
  rowSortingFeature,
  sortFn_datetime,
  tableFeatures,
  type Cell,
  type CellContext,
  type CellData,
  type ColumnDef,
  type ColumnMeta,
  type Header,
  type HeaderContext,
  type ReactTable,
  type Row,
  type RowData
} from '@tanstack/react-table'

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })

type SortedRow = { getValue: (columnId: string) => unknown }

const textOf = (row: SortedRow, columnId: string) => {
  const value = row.getValue(columnId)
  return typeof value === 'string' || typeof value === 'number' ? String(value) : ''
}

const naturalOrder = (left: SortedRow, right: SortedRow, columnId: string) =>
  collator.compare(textOf(left, columnId), textOf(right, columnId))

/**
 * The TanStack Table features every data grid uses. Grids sort, hide and resize columns and page on the server.
 * Selection is the grid's own.
 *
 * A grid that holds all its rows leaves out `onSortingChange`, and then sorts by the `accessorFn` of its columns. For text,
 * `auto` sorting picks one of two functions from sampled values, so both names are the same natural order.
 */
export const dataGridFeatures = tableFeatures({
  rowSortingFeature,
  sortedRowModel: createSortedRowModel(),
  sortFns: { alphanumeric: naturalOrder, datetime: sortFn_datetime, text: naturalOrder },
  columnVisibilityFeature,
  columnSizingFeature,
  columnResizingFeature,
  rowPaginationFeature
})

type DataGridFeatures = typeof dataGridFeatures

export type DataGridColumnDef<TData extends RowData, TValue extends CellData = CellData> = ColumnDef<
  DataGridFeatures,
  TData,
  TValue
>
export type DataGridColumnMeta<TData extends RowData, TValue extends CellData = CellData> = ColumnMeta<
  DataGridFeatures,
  TData,
  TValue
>
export type DataGridRow<TData extends RowData> = Row<DataGridFeatures, TData>
export type DataGridCell<TData extends RowData, TValue extends CellData = CellData> = Cell<
  DataGridFeatures,
  TData,
  TValue
>
export type DataGridCellContext<TData extends RowData, TValue extends CellData = CellData> = CellContext<
  DataGridFeatures,
  TData,
  TValue
>
export type DataGridHeader<TData extends RowData, TValue extends CellData = CellData> = Header<
  DataGridFeatures,
  TData,
  TValue
>
export type DataGridHeaderContext<TData extends RowData, TValue extends CellData = CellData> = HeaderContext<
  DataGridFeatures,
  TData,
  TValue
>
export type DataGridTable<TData extends RowData> = ReactTable<DataGridFeatures, TData>
