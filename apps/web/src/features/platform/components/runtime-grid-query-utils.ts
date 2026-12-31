import type { DockerHostsRead } from '@/shared/contracts/platform'
import type { PlatformGridQuery } from '@/shared/model/platform/platform-grid-search'
import type { DataGridFilterEntry } from '@/shared/ui/data-grid/data-grid-workspace'

/** What the filter by host shows: the host's name, or its id once Rebroid no longer knows the host. */
export const hostFilterLabel = ({ hosts }: Pick<DockerHostsRead, 'hosts'>, hostId: string | undefined) =>
  hostId ? (hosts.find(host => host.id === hostId)?.name ?? hostId) : undefined

/** One filter of a list. Without a value it is off. */
export type InventoryFilter = {
  id: Exclude<keyof PlatformGridQuery, 'q' | 'sort' | 'ownership'>
  label: string
  value: string | undefined
}

/** The chips of the filters that are on, and one change that turns them all off. */
export const inventoryFilterState = (
  filters: readonly InventoryFilter[],
  change: (patch: { [Name in InventoryFilter['id']]?: undefined }) => void
) => ({
  activeFilters: filters.flatMap(({ id, label, value }): DataGridFilterEntry[] =>
    value === undefined ? [] : [{ id, label, value, onRemove: () => change({ [id]: undefined }) }]
  ),
  resetFilters: () => change(Object.fromEntries(filters.map(({ id }) => [id, undefined])))
})
