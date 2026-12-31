'use client'

import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useInventoryRefresh } from '@/hooks/use-router-refresh'
import { useStreamedPage } from '@/hooks/use-streamed'
import { dockerListName, findSeenDockerHosts } from '@/shared/model/platform/seen-docker-lists'
import type { RuntimeInventoryResource } from '../pages/runtime-inventory-page-headers'
import type { DockerInventory } from '@/shared/contracts/platform'
import type { PageRead, Streamed } from '@/shared/model/streamed'

/** One kind of Docker resource as its page reads it. */
export type InventorySource<Row> = Streamed<PageRead<DockerInventory<Row>>>

/** What a section with a list of Docker resources shows. */
export type InventoryList<Row> = {
  inventory: DockerInventory<Row>
  /** No rows yet, so the grid draws placeholders for them. */
  loading?: boolean
  /** The rows are from an earlier visit, so their actions wait. */
  outdated?: boolean
}

/**
 * What a page of Docker resources shows: its list, else the one from the last visit, else an empty one whose rows are
 * still loading. Without a source the page itself is loading.
 */
export const useInventoryPage = <Row>(resource: RuntimeInventoryResource, source: InventorySource<Row> | undefined) => {
  const client = useQueryClient()
  // The hosts decide whether the list has a column for them, so the placeholders take those of any list seen before.
  const [placeholder] = useState((): DockerInventory<Row> => ({
    rows: [],
    hosts: findSeenDockerHosts(client),
    unavailableHosts: []
  }))
  const { data, current, outdated, failure } = useStreamedPage(source, dockerListName(resource), '')
  const refresh = useInventoryRefresh(data, source !== undefined && !current)
  const list: InventoryList<Row> = { inventory: data ?? placeholder, loading: !data, outdated }
  return { list, failure, refresh }
}
