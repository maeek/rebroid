'use client'

import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useSearchParams } from 'next/navigation'
import { useInventoryRefresh } from '@/hooks/use-router-refresh'
import { useStreamedPage } from '@/hooks/use-streamed'
import { platformGridQueryFromSearchParams } from '@/shared/model/platform/platform-grid-search'
import { dockerListName, findSeenDockerHosts } from '@/shared/model/platform/seen-docker-lists'
import type { RuntimeInventoryResource } from '../pages/runtime-inventory-page-headers'
import type { DockerHostsRead } from '@/shared/contracts/platform'
import type { PageRead, Streamed } from '@/shared/model/streamed'

export type InventoryGridQuery = ReturnType<typeof platformGridQueryFromSearchParams>

/** One list of Docker resources as its page reads it. The query is part of the answer, so the two always match. */
export type InventorySource<TGrid> = Streamed<PageRead<{ grid: TGrid; gridQuery: InventoryGridQuery }>>

/** What a section with a list of Docker resources shows. */
export type InventoryList<TGrid, TQuery> = {
  grid: TGrid
  gridQuery: TQuery
  /** No rows yet, so the grid draws placeholders for them. */
  loading?: boolean
  /** The rows are from an earlier visit, so their actions wait. */
  outdated?: boolean
}

/**
 * What a page of Docker resources shows: its list, else the one from the last visit, else an empty one whose rows are
 * still loading. Without a source the page itself is loading.
 */
export const useInventoryPage = <TGrid extends DockerHostsRead>(
  resource: RuntimeInventoryResource,
  source: InventorySource<TGrid> | undefined,
  empty: TGrid
) => {
  const client = useQueryClient()
  // The hosts decide whether the list has a column for them, so the placeholders take those of any list seen before.
  const [placeholder] = useState(() => ({ ...empty, hosts: findSeenDockerHosts(client) }))
  const address = platformGridQueryFromSearchParams(Object.fromEntries(useSearchParams()))
  const { data, current, outdated, failure } = useStreamedPage(
    source,
    dockerListName(resource),
    JSON.stringify(address)
  )
  const refresh = useInventoryRefresh(data?.grid)
  const list: InventoryList<TGrid, InventoryGridQuery> = {
    grid: data?.grid ?? placeholder,
    gridQuery: data?.gridQuery ?? address,
    loading: !data,
    outdated
  }
  return {
    list,
    failure,
    refresh: { ...refresh, isRefreshing: refresh.isRefreshing || (source !== undefined && !current) }
  }
}
