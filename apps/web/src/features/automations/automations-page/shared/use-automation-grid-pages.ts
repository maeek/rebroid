'use client'

import { getBff } from '@/lib/http/bff'
import { useAppendedPages } from '@/shared/ui/data-grid/use-appended-pages'
import { usePhoneViewport } from '@/shared/ui/use-phone-viewport'
import { buildAutomationGridHref } from './grid-query-utils'
import type { AutomationTriggersGridQuery } from '@/shared/contracts/automation'

type GridPage<TItem> = { items: TItem[]; total: number; page: number; pageSize: number }

/** On phones, the workflows and schedules grids load later pages as they scroll instead of paging. */
export const useAutomationGridPages = <TItem extends { id: string }>({
  endpoint,
  page,
  gridQuery,
  itemLabel
}: {
  endpoint: '/api/bff/automations/workflows' | '/api/bff/automations/triggers'
  page: GridPage<TItem>
  gridQuery: AutomationTriggersGridQuery
  itemLabel: string
}) =>
  useAppendedPages({
    enabled: usePhoneViewport(),
    queryKey: [endpoint, gridQuery],
    firstPage: page.items,
    pageIndex: page.page - 1,
    pageSize: page.pageSize,
    total: page.total,
    getId: item => item.id,
    fetchPage: (pageIndex, signal) =>
      getBff<GridPage<TItem>>(
        buildAutomationGridHref(endpoint, { gridQuery, pageSize: page.pageSize, patch: { page: pageIndex + 1 } }),
        signal
      ),
    itemLabel
  })
