'use client'

import { useMemo } from 'react'
import { useRouter } from 'next/navigation'
import { serializeSortParam } from '@/shared/model/search-params'
import { keepOpenDetails } from '@/shared/ui/data-grid/use-grid-details'
import { useRoutedGridQuery } from '@/shared/ui/data-grid/use-routed-grid-query'
import { useRowSelection } from '@/shared/ui/data-grid/use-row-selection'
import type { OnChangeFn, SortingState } from '@tanstack/react-table'
import type { Route } from 'next'

interface ResourceGridQuery {
  page?: number
  pageSize?: number
  q?: string
  sort?: string
}

interface ResourceGridHrefInput<TQuery extends ResourceGridQuery> {
  gridQuery: TQuery
  pageSize: number
  patch: Partial<TQuery>
}

export const useResourceGridController = <TItem extends { id: string }, TQuery extends ResourceGridQuery>({
  items,
  gridQuery,
  pageSize,
  parseSort,
  buildHref,
  history = 'replace'
}: {
  items: TItem[]
  gridQuery: TQuery
  pageSize?: number
  parseSort: (sort: string | undefined) => SortingState
  history?: 'replace' | 'push'
  buildHref: (input: ResourceGridHrefInput<TQuery>) => Route
}) => {
  const router = useRouter()
  const resetPage = pageSize === undefined ? {} : { page: 1 }
  const { query, searchDraft, setSearchDraft, isNavigating, submit } = useRoutedGridQuery({
    committedQuery: gridQuery,
    hrefFor: next => buildHref({ gridQuery: next, pageSize: pageSize ?? 20, patch: {} }),
    searchFrom: next => next.q,
    navigate: href => {
      const next = keepOpenDetails(href)
      if (history === 'push') router.push(next)
      else router.replace(next, { scroll: false })
    }
  })
  const { selectedIds, setSelectedIds, deselect } = useRowSelection(items)
  const sorting = useMemo(() => parseSort(query.sort), [query.sort, parseSort])

  const selectedItems = items.filter(item => selectedIds.has(item.id))
  const pushGridParams = (patch: Partial<TQuery>) => submit(current => ({ ...current, ...patch }))
  const onSortingChange: OnChangeFn<SortingState> = updater => {
    submit(current => ({
      ...current,
      sort: serializeSortParam(typeof updater === 'function' ? updater(parseSort(current.sort)) : updater),
      ...resetPage
    }))
  }

  return {
    search: searchDraft,
    setSearch: setSearchDraft,
    query,
    isNavigating,
    selectedIds,
    setSelectedIds,
    selectedItems,
    sorting,
    pushGridParams,
    onSearch: (value: string) =>
      submit(current => ({ ...current, q: value.trim() || undefined, ...resetPage }), { search: value }),
    onSortingChange,
    onPageIndexChange: (pageIndex: number) => pushGridParams({ page: pageIndex + 1 } as Partial<TQuery>),
    // A full prefetch loads the page's data, so "Next" opens at once; the visit right after a hover is fresh enough.
    prefetchPage: (pageIndex: number) =>
      router.prefetch(
        buildHref({ gridQuery: { ...query, page: pageIndex + 1 }, pageSize: pageSize ?? 20, patch: {} }),
        {
          kind: 'full'
        }
      ),
    deselectItems: deselect,
    refresh: () => router.refresh()
  }
}
