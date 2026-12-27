import { withQuery } from '@/shared/navigation/path'
import type { DockerHostsRead } from '@/shared/contracts/platform'
import type { DataGridFilterEntry } from '@/shared/ui/data-grid/data-grid-workspace'
import type { Route } from 'next'

type PlatformGridQuery = {
  q?: string
  ownership?: string
  sort?: string
}

type PlatformGridHrefInput<TQuery extends PlatformGridQuery> = {
  basePath: Route
  gridQuery: TQuery
  patch: Partial<TQuery>
}

const compactPlatformGridParams = (values: Record<string, string | number | undefined>) => {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(values)) {
    const text = String(value ?? '').trim()
    const isDefaultOwnership = key === 'ownership' && text === 'managed'
    const isDefaultAllFilter =
      ['usage', 'runtimeKind', 'gmsMode', 'trait', 'attachment', 'deviceStatus'].includes(key) && text === 'all'
    if (text && !isDefaultOwnership && !isDefaultAllFilter) params.set(key, text)
  }
  return params
}

export const buildPlatformGridHref = <TQuery extends PlatformGridQuery>({
  basePath,
  gridQuery,
  patch
}: PlatformGridHrefInput<TQuery>) => {
  const query = { ...gridQuery, ...patch }
  const params = compactPlatformGridParams({
    ...query,
    ownership: query.ownership ?? 'managed'
  })

  return withQuery(basePath, params)
}

/** What the filter by host shows: the host's name, or its id once Rebroid no longer knows the host. */
export const hostFilterLabel = ({ hosts }: Pick<DockerHostsRead, 'hosts'>, hostId: string | undefined) =>
  hostId ? (hosts.find(host => host.id === hostId)?.name ?? hostId) : undefined

/** One filter of a list. Without a value it is off; removing it sets the query back to `reset`. */
export type InventoryFilter<Q> = {
  [K in keyof Q & string]-?: { id: K; label: string; value: string | undefined; reset?: Q[K] }
}[keyof Q & string]

/** The chips of the filters that are on, and one patch that resets them all. */
export const inventoryFilterState = <Q extends object>(
  filters: readonly InventoryFilter<Q>[],
  push: (patch: Partial<Q>) => void
) => {
  const resetOf = (list: readonly InventoryFilter<Q>[]) =>
    Object.fromEntries(list.map(filter => [filter.id, filter.reset])) as Partial<Q>
  const activeFilters = filters.flatMap((filter): DataGridFilterEntry[] =>
    filter.value === undefined
      ? []
      : [{ id: filter.id, label: filter.label, value: filter.value, onRemove: () => push(resetOf([filter])) }]
  )
  return { activeFilters, resetFilters: () => push(resetOf(filters)) }
}
