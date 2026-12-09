'use client'

import { useEffect, useRef } from 'react'
import { useInfiniteQuery } from '@tanstack/react-query'
import type { DataGridLoadMore } from './data-grid-load-more'

type PageResult<TItem> = { items: TItem[]; total: number }

/**
 * Appends the pages after a paged grid's current page, for phones, where a list that loads as it scrolls fits the
 * thumb better than a pager. Pages are fetched only when the grid asks. Offsets can shift as rows arrive, so rows
 * already shown are skipped. A filter or sort change starts over; a refresh of the first page (after an edit, say)
 * refetches the pages already loaded, so their rows stay current and the list keeps its length.
 */
export const useAppendedPages = <TItem>({
  enabled,
  queryKey,
  firstPage,
  pageIndex,
  pageSize,
  total,
  getId,
  fetchPage,
  itemLabel
}: {
  /** Off on desktop: the grid keeps its pager and nothing is fetched. */
  enabled: boolean
  /** Identifies the grid and its filters and sort; a change starts over. */
  queryKey: readonly unknown[]
  firstPage: TItem[]
  /** The current page, counted from 0. */
  pageIndex: number
  pageSize: number
  total: number
  getId: (item: TItem) => string
  /** Fetches a page by its index, counted from 0. */
  fetchPage: (pageIndex: number, signal: AbortSignal) => Promise<PageResult<TItem>>
  itemLabel: string
}): { rows: TItem[]; loadMore: DataGridLoadMore | undefined } => {
  const more = useInfiniteQuery({
    queryKey: ['appended-pages', ...queryKey, pageIndex, pageSize],
    queryFn: ({ pageParam, signal }) => fetchPage(pageParam, signal),
    initialPageParam: pageIndex + 1,
    getNextPageParam: (last, _pages, lastPageParam) =>
      last.items.length === 0 || (lastPageParam + 1) * pageSize >= last.total ? undefined : lastPageParam + 1,
    enabled: false,
    retry: false
  })
  const shownFirstPage = useRef(firstPage)
  const hasLoaded = Boolean(more.data?.pages.length)
  const { refetch } = more
  useEffect(() => {
    if (shownFirstPage.current === firstPage) return
    shownFirstPage.current = firstPage
    if (hasLoaded) void refetch()
  }, [firstPage, hasLoaded, refetch])

  if (!enabled || (pageIndex + 1) * pageSize >= total) return { rows: firstPage, loadMore: undefined }

  const loaded = more.data?.pages ?? []
  const seen = new Set(firstPage.map(getId))
  const rows = [...firstPage]
  for (const loadedPage of loaded)
    for (const item of loadedPage.items) {
      const id = getId(item)
      if (seen.has(id)) continue
      seen.add(id)
      rows.push(item)
    }
  const latestTotal = loaded.at(-1)?.total ?? total
  const hasMore = loaded.length === 0 ? true : more.hasNextPage
  return {
    rows,
    loadMore: {
      hasMore,
      loading: more.isFetching,
      failed: more.isError,
      onLoadMore: () => void more.fetchNextPage({ cancelRefetch: false }),
      total: latestTotal,
      itemLabel
    }
  }
}
