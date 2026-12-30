import { getCompactSlot } from './data-grid-slots'
import type { DataGridColumnDef } from './data-grid-features'
import type { ColumnSizingState, ColumnVisibilityState, RowData } from '@tanstack/react-table'

/** Kinds whose values are short, so more width would only part them from their neighbours. */
const shortKinds = new Set(['number', 'bytes', 'time', 'status', 'id'])

export const defaultColumnSize = 160
export const maxColumnSize = 720

const columnId = <TData extends RowData>(column: DataGridColumnDef<TData>) =>
  column.id ?? ('accessorKey' in column ? String(column.accessorKey) : '')

/**
 * Shares the width a table has left over between its text columns, twice as much to the title, so a value is not cut
 * off beside an empty area. A column grows to two and a half times its size at most, or the values of a short row
 * would stand too far apart on a wide screen.
 */
export const growColumns = <TData extends RowData>(
  columns: readonly DataGridColumnDef<TData>[],
  visibility: ColumnVisibilityState,
  sizing: ColumnSizingState,
  availableWidth: number
): ColumnSizingState => {
  const visible = columns.filter(column => visibility[columnId(column)] !== false)
  const title =
    visible.find(column => getCompactSlot(column.meta) === 'title') ??
    visible.find(column => !columnId(column).startsWith('__'))
  const used = visible.reduce(
    (total, column) => total + (sizing[columnId(column)] ?? column.size ?? defaultColumnSize),
    0
  )
  let growing = visible.flatMap(column => {
    const id = columnId(column)
    const fixed = column.meta?.kind ? shortKinds.has(column.meta.kind) : getCompactSlot(column.meta) === 'control'
    if (fixed || column.meta?.grow === false || id in sizing || column.enableResizing === false) return []
    const size = column.size ?? defaultColumnSize
    return [
      {
        id,
        size,
        width: size,
        weight: column === title ? size * 2 : size,
        limit: Math.max(size, Math.min(size * 2.5, column.maxSize ?? maxColumnSize))
      }
    ]
  })
  const grown: ColumnSizingState = { ...sizing }
  let left = Math.floor(availableWidth - used)
  while (left >= 1 && growing.length > 0) {
    const weights = growing.reduce((total, column) => total + column.weight, 0)
    const share = left / weights
    for (const column of growing) {
      const width = Math.min(column.limit, Math.floor(column.width + share * column.weight))
      left -= width - column.width
      column.width = width
      grown[column.id] = width
    }
    // Rounding can leave a few pixels that no column can take.
    const next = growing.filter(column => column.width < column.limit)
    if (next.length === growing.length) break
    growing = next
  }
  return grown
}
