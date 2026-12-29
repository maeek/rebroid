import { HostName } from '@/shared/ui/host-name'
import type { RowData } from '@tanstack/react-table'
import type { DataGridColumnDef } from './data-grid-features'

/**
 * The agent of each row, in its colour. It is the first column of a list that covers more than one agent, and left out
 * of a list with a single one, where every row would say the same.
 */
export const hostColumn = <Row extends RowData>({
  label,
  hostOf,
  sortable = true,
  mobile = 'subtitle'
}: {
  label: string
  hostOf: (row: Row) => { hostId: string; name: string }
  sortable?: boolean
  mobile?: 'subtitle' | 'hidden'
}): DataGridColumnDef<Row> => ({
  id: 'host',
  accessorFn: row => hostOf(row).name,
  header: label,
  size: 130,
  maxSize: 240,
  enableSorting: sortable,
  meta: { label, mobile, skeleton: { kind: 'text', width: 'w-20' } },
  cell: ({ row }) => <HostName {...hostOf(row.original)} />
})
