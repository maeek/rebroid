'use client'

import { useInfiniteQuery } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { getBff } from '@/lib/http/bff'
import type {
  AutomationRunHistoryRow,
  WorkflowRunHistoryPage,
  WorkflowRunHistoryQuery
} from '@/shared/contracts/automation'
import type { DataGridLoadMore } from '@/shared/ui/data-grid/data-grid-load-more'

const queryFields = ['q', 'sort', 'status', 'trigger', 'targetDeviceId', 'targetHostId', 'pageSize'] as const

/**
 * Appends later pages of run history to the server-rendered first page. Pages are fetched only when the grid asks,
 * by the cursor the previous page returned, so new runs cannot repeat rows. A new first page (a refresh, a filter
 * or sort change) starts over.
 */
export const useRunHistoryPages = ({
  firstPage,
  nextCursor,
  total,
  workflowId,
  query
}: {
  firstPage: AutomationRunHistoryRow[]
  nextCursor: string | null | undefined
  total: number
  workflowId: string | undefined
  query: WorkflowRunHistoryQuery
}): { rows: AutomationRunHistoryRow[]; loadMore: DataGridLoadMore | undefined } => {
  const t = useTranslations('automationRuns.history')
  const filters = queryFields.map(field => query[field] ?? null)
  const more = useInfiniteQuery({
    queryKey: ['workflow-run-history', workflowId ?? null, filters, nextCursor ?? null, firstPage[0]?.id ?? null],
    queryFn: ({ pageParam, signal }) => {
      const params = new URLSearchParams({ cursor: pageParam })
      if (workflowId) params.set('workflowId', workflowId)
      for (const [index, field] of queryFields.entries()) {
        const value = filters[index]
        if (value !== null) params.set(field, String(value))
      }
      return getBff<WorkflowRunHistoryPage>(`/api/bff/automations/run-history?${params}`, signal)
    },
    initialPageParam: nextCursor ?? '',
    getNextPageParam: page => page.nextCursor ?? undefined,
    enabled: false,
    retry: false
  })

  if (!nextCursor) return { rows: firstPage, loadMore: undefined }

  const loaded = more.data?.pages ?? []
  const seen = new Set(firstPage.map(run => run.id))
  const rows = [...firstPage]
  for (const page of loaded)
    for (const run of page.items) {
      if (seen.has(run.id)) continue
      seen.add(run.id)
      rows.push(run)
    }
  const hasMore = loaded.length === 0 ? true : more.hasNextPage
  return {
    rows,
    loadMore: {
      hasMore,
      loading: more.isFetching,
      failed: more.isError,
      onLoadMore: () => void more.fetchNextPage({ cancelRefetch: false }),
      total,
      itemLabel: t('itemPlural')
    }
  }
}
