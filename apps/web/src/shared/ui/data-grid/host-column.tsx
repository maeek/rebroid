import { HostName } from '@/shared/ui/host-name'
import type { DataGridColumnDef } from './data-grid-features'
import type { DataGridFilter } from './data-grid-filters'
import type { RowData } from '@tanstack/react-table'

/**
 * The agent of each row, in its colour. It is the first column of a list that covers more than one agent, and left out
 * of a list with a single one, where every row would say the same.
 *
 * It has room for about eight characters and does not grow with the list. The tooltip and the details of the row have
 * a longer name in full, and the column can be dragged wider.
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
  size: 120,
  maxSize: 240,
  enableSorting: sortable,
  meta: { mobile, grow: false, skeleton: { kind: 'text', width: 'w-20' } },
  cell: ({ row }) => <HostName {...hostOf(row.original)} />
})

type NamedHost = { hostId: string; name: string }

/** The name of a host, or its id when it is gone. */
export const hostNameOf = (hosts: readonly NamedHost[], hostId: string) =>
  hosts.find(host => host.hostId === hostId)?.name ?? hostId

/** The host column of a list of what these hosts have, or nothing while there is a single one. */
export const hostColumns = <Row extends { hostId: string }>(
  hosts: readonly NamedHost[],
  label: string
): DataGridColumnDef<Row>[] =>
  hosts.length > 1
    ? [hostColumn<Row>({ label, hostOf: ({ hostId }) => ({ hostId, name: hostNameOf(hosts, hostId) }) })]
    : []

/** The filter for one of these hosts. */
export const hostFilterOf = (
  hosts: readonly NamedHost[],
  filter: Pick<DataGridFilter, 'label' | 'allLabel' | 'value' | 'onChange'>
): DataGridFilter => ({
  ...filter,
  id: 'host',
  options: hosts.map(({ hostId, name }) => ({
    value: hostId,
    text: name,
    label: (
      <HostName
        hostId={hostId}
        name={name}
      />
    )
  }))
})
