import type { DataGridRow } from './data-grid-features'
import type { RowData } from '@tanstack/react-table'

export type GridEntry<TData extends RowData> =
  { kind: 'group'; key: string; label: string; count: number } | { kind: 'row'; key: string; row: DataGridRow<TData> }

export const flattenRowGroups = <TData extends RowData>(
  rows: DataGridRow<TData>[],
  getLabel: ((row: TData) => string) | undefined
) => {
  const list: GridEntry<TData>[] = []
  const indexById = new Map<string, number>()
  if (!getLabel) {
    rows.forEach((row, index) => {
      list.push({ kind: 'row', key: row.id, row })
      indexById.set(row.id, index)
    })
    return { list, indexById }
  }
  const groups = new Map<string, DataGridRow<TData>[]>()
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

/** Rows per group label in list order; an ungrouped grid has one unlabelled group. */
export const groupRowsByLabel = <TData extends RowData>(
  list: GridEntry<TData>[],
  rows: DataGridRow<TData>[],
  grouped: boolean
) => {
  const rowGroups = new Map<string | undefined, DataGridRow<TData>[]>()
  if (!grouped || rows.length === 0) {
    rowGroups.set(undefined, rows)
    return rowGroups
  }
  let label: string | undefined
  for (const entry of list) {
    if (entry.kind === 'group') {
      label = entry.label
      rowGroups.set(label, [])
    } else {
      rowGroups.get(label)?.push(entry.row)
    }
  }
  return rowGroups
}
