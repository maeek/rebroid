'use client'

import { useMemo } from 'react'
import { useTranslations } from 'next-intl'
import { parsePlatformInventorySort } from '@/shared/model/platform-inventory-sort'
import { useResourceGridController } from '@/shared/ui/data-grid/use-resource-grid-controller'
import { hostFilterLabel, inventoryFilterState, type InventoryFilter } from '../components/runtime-grid-query-utils'
import type { InventoryList } from './use-inventory-page'
import type { RuntimeInventoryResource } from '../pages/runtime-inventory-page-headers'
import type { DockerHostsRead } from '@/shared/contracts/platform'
import type { Route } from 'next'

type InventoryQuery = { q?: string; sort?: string; host?: string; ownership?: 'managed' | 'all' }

/** The list of one kind of Docker resource on every host: its query, its filters and the selected rows. */
export const useRuntimeInventory = <TItem extends { hostId: string }, TQuery extends InventoryQuery>({
  resource,
  grid,
  gridQuery,
  loading = false,
  outdated = false,
  filters,
  buildHref,
  rowId
}: InventoryList<DockerHostsRead & { items: TItem[] }, TQuery> & {
  resource: RuntimeInventoryResource
  /** The filters of this kind. The host is added here. */
  filters: readonly InventoryFilter<TQuery>[]
  buildHref: (input: { gridQuery: TQuery; patch: Partial<TQuery> }) => Route
  /** Key of a row, unique across hosts. Keep it stable. */
  rowId: (item: TItem) => string
}) => {
  const t = useTranslations('platform')
  const rows = useMemo(() => grid.items.map(item => ({ id: rowId(item) })), [grid.items, rowId])
  const controller = useResourceGridController({
    items: rows,
    gridQuery,
    parseSort: sort => parsePlatformInventorySort(resource, sort),
    buildHref
  })
  const { selectedIds, pushGridParams } = controller
  const hostFilter = { id: 'host', label: t('filters.host'), value: hostFilterLabel(grid, gridQuery.host) }
  const { activeFilters, resetFilters } = inventoryFilterState<TQuery>(
    [hostFilter as InventoryFilter<TQuery>, ...filters],
    pushGridParams
  )
  const change = (patch: Pick<InventoryQuery, 'host' | 'ownership'>) => pushGridParams(patch as Partial<TQuery>)

  return {
    ...controller,
    resource,
    grid,
    gridQuery,
    loading,
    outdated,
    rowId,
    selected: grid.items.filter(item => selectedIds.has(rowId(item))),
    ownership: controller.query.ownership ?? 'all',
    showHost: grid.hosts.length > 1,
    showOwnership: (ownership: 'managed' | 'all') => change({ ownership }),
    showEveryHost: () => change({ host: undefined }),
    activeFilters,
    resetFilters
  }
}

/** The part of a list that does not depend on the filters of its kind. */
export type RuntimeInventory<TItem extends { hostId: string }> = Omit<
  ReturnType<typeof useRuntimeInventory<TItem, InventoryQuery>>,
  'pushGridParams'
>
