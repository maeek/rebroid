'use client'

import { useMemo } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { parsePlatformInventorySort } from '@/shared/model/platform-inventory-sort'
import { serializeSortParam } from '@/shared/model/search-params'
import { useRowSelection } from '@/shared/ui/data-grid/use-row-selection'
import { hostFilterLabel, inventoryFilterState, type InventoryFilter } from '../components/runtime-grid-query-utils'
import type { useInventoryGrid } from './use-inventory-grid'
import type { RuntimeInventoryResource } from '../pages/runtime-inventory-page-headers'
import type { OnChangeFn, SortingState } from '@tanstack/react-table'

/** The list of one kind of Docker resource on every host: its query, its filters and the selected rows. */
export const useRuntimeInventory = <TItem extends { hostId: string }>({
  resource,
  filters,
  rowId,
  ...list
}: ReturnType<typeof useInventoryGrid<TItem, { items: TItem[] }>> & {
  resource: RuntimeInventoryResource
  /** The filters of this kind. The host is added here. */
  filters: readonly InventoryFilter[]
  /** Key of a row, unique across hosts. Keep it stable. */
  rowId: (item: TItem) => string
}) => {
  const { grid, query, changeQuery } = list
  const t = useTranslations('platform')
  const router = useRouter()
  const { selectedIds, selected, setSelectedIds, deselect } = useRowSelection(grid.items, rowId)
  const sorting = useMemo(() => parsePlatformInventorySort(resource, query.sort), [resource, query.sort])
  const onSortingChange: OnChangeFn<SortingState> = updater =>
    changeQuery({ sort: serializeSortParam(typeof updater === 'function' ? updater(sorting) : updater) })

  return {
    ...list,
    resource,
    rowId,
    selectedIds,
    selected,
    setSelectedIds,
    deselectItems: deselect,
    sorting,
    onSortingChange,
    showHost: grid.hosts.length > 1,
    refresh: () => router.refresh(),
    ...inventoryFilterState(
      [{ id: 'host', label: t('filters.host'), value: hostFilterLabel(grid, query.host) }, ...filters],
      changeQuery
    )
  }
}

export type RuntimeInventory<TItem extends { hostId: string }> = ReturnType<typeof useRuntimeInventory<TItem>>
