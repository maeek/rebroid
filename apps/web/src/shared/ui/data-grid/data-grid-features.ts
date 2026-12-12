import {
  columnResizingFeature,
  columnSizingFeature,
  columnVisibilityFeature,
  createSortedRowModel,
  rowPaginationFeature,
  rowSortingFeature,
  sortFn_alphanumeric,
  sortFn_datetime,
  sortFn_text,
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

/**
 * The TanStack Table features every data grid uses. Grids sort, hide and resize columns and page on the server.
 * Selection is the grid's own. The sort functions are the ones `auto` sorting picks from sampled values.
 */
export const dataGridFeatures = tableFeatures({
  rowSortingFeature,
  sortedRowModel: createSortedRowModel(),
  sortFns: { alphanumeric: sortFn_alphanumeric, datetime: sortFn_datetime, text: sortFn_text },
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
