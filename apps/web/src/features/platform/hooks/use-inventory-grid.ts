'use client'

import { useCallback, useMemo } from 'react'
import { platformGridParams, platformGridQueryFromSearchParams } from '@/shared/model/platform/platform-grid-search'
import { useAddressText, useAddressValues } from '@/shared/ui/data-grid/use-address-filters'
import type { InventoryList } from './use-inventory-page'
import type { OnDockerHost } from '@/shared/contracts/platform'
import type { PlatformGridQuery } from '@/shared/model/platform/platform-grid-search'

/**
 * The rows of a list as its address asks for them. `arrange` filters and sorts, and says what the filters can choose;
 * keep it stable.
 */
export const useInventoryGrid = <Row, Arranged extends object>(
  { inventory: { rows, hosts, unavailableHosts }, loading = false, outdated = false }: InventoryList<Row>,
  arrange: (rows: OnDockerHost<Row>[], query: PlatformGridQuery) => Arranged
) => {
  const [address, setAddress] = useAddressValues(platformGridParams)
  const { search } = useAddressText()
  const query = useMemo(
    () => platformGridQueryFromSearchParams({ ...address, q: search.applied }),
    [address, search.applied]
  )
  const grid = useMemo(
    () => ({ ...arrange(rows, query), hosts, unavailableHosts }),
    [arrange, rows, query, hosts, unavailableHosts]
  )
  const changeQuery = useCallback(
    (patch: Partial<Omit<PlatformGridQuery, 'q'>>) =>
      setAddress(
        Object.fromEntries(
          Object.entries(patch).map(([name, value]) => [name, value === undefined || value === 'all' ? '' : value])
        )
      ),
    [setAddress]
  )
  return { grid, query, changeQuery, search, loading, outdated }
}
