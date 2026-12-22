import { useMemo } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { usePhoneViewport } from '@/hooks/use-phone-viewport'
import { getBff } from '@/lib/http/bff'
import { appResourceHref } from '@/shared/model/applications/app-resource-links'
import { serializeSortParam } from '@/shared/model/search-params'
import { pagePath, withQuery } from '@/shared/navigation/path'
import { useAppendedPages } from '@/shared/ui/data-grid/use-appended-pages'
import { useRoutedGridQuery } from '@/shared/ui/data-grid/use-routed-grid-query'
import { activityFilterEntries, compactActivityParams } from './activity-format'
import { useAuditMessages } from './use-audit-messages'
import type { ActivityEventsTableProps } from './activity-types'
import type { AuditEventPage, AuditFilterValues } from '@/shared/contracts/audit'
import type { SortingState } from '@tanstack/react-table'

type QueryPatch = Partial<AuditFilterValues> & { page?: number; pageSize?: number; sort?: string }
type ActivityQuery = QueryPatch & { page: number; pageSize: number }

const defaultSort = 'createdAt:desc'
const dateQueryValue = (value: string | undefined, boundary: string) =>
  value?.endsWith(`T${boundary}`) ? value.slice(0, 10) : value

export const useActivityQuery = ({
  filters,
  sorting,
  result,
  application,
  facets,
  loading
}: ActivityEventsTableProps) => {
  const router = useRouter()
  const t = useTranslations('settingsActivity')
  const audit = useAuditMessages()
  const basePath = application
    ? (application.href ?? appResourceHref(application.id, 'activity'))
    : pagePath('/admin/security/audit-log')
  const appScope = application ? { resourceType: application.resourceType ?? 'device', resourceId: application.id } : {}

  const paramsFor = (query: ActivityQuery) =>
    compactActivityParams({
      ...query,
      from: dateQueryValue(query.from, '00:00:00.000Z'),
      to: dateQueryValue(query.to, '23:59:59.999Z'),
      sort: query.sort === defaultSort ? undefined : query.sort
    })

  const hrefFor = (query: ActivityQuery) => {
    const params = paramsFor(query)
    if (application) {
      params.delete('resourceType')
      params.delete('resourceId')
    }
    return withQuery(basePath, params)
  }

  const { query, searchDraft, setSearchDraft, isNavigating, submit } = useRoutedGridQuery<ActivityQuery>({
    committedQuery: {
      ...filters,
      ...appScope,
      sort: serializeSortParam(sorting),
      page: result.page,
      pageSize: result.pageSize
    },
    hrefFor,
    searchFrom: next => next.search,
    navigate: href => router.push(href, { scroll: false })
  })

  // Phones load later pages as the log scrolls, from the filters and sort the server rendered.
  const committed: ActivityQuery = {
    ...filters,
    ...appScope,
    sort: serializeSortParam(sorting),
    page: result.page,
    pageSize: result.pageSize
  }
  const pages = useAppendedPages({
    enabled: usePhoneViewport() && !loading,
    queryKey: ['activity', paramsFor({ ...committed, page: 1 }).toString()],
    firstPage: result.events,
    pageIndex: result.page - 1,
    pageSize: result.pageSize,
    total: result.total,
    getId: event => String(event.id),
    fetchPage: async (pageIndex, signal) => {
      const page = await getBff<AuditEventPage>(
        `/api/bff/activity?${paramsFor({ ...committed, page: pageIndex + 1 })}`,
        signal
      )
      return { items: page.events, total: page.total }
    },
    itemLabel: t('table.itemLabel')
  })

  const pushParams = (patch: QueryPatch) => {
    if (loading) return
    submit(current => ({ ...current, page: 1, ...patch, ...appScope }), {
      search: Object.hasOwn(patch, 'search') ? (patch.search ?? '') : undefined
    })
  }

  const resetFilters = () => {
    if (loading) return
    submit(() => ({ ...appScope, page: 1, pageSize: 20, sort: defaultSort }), {
      href: basePath,
      search: ''
    })
  }

  const exportParams = compactActivityParams({ ...filters, ...appScope, sort: serializeSortParam(sorting) })
  const activeFilters = useMemo(
    () =>
      activityFilterEntries(filters, facets, {
        names: {
          search: t('filter.names.search'),
          actor: t('filter.names.actor'),
          category: t('filter.names.category'),
          action: t('filter.names.action'),
          resourceType: t('filter.names.resourceType'),
          resourceId: t('filter.names.resourceId'),
          outcome: t('filter.names.outcome'),
          from: t('filter.names.from'),
          to: t('filter.names.to')
        },
        audit
      }),
    [filters, facets, t, audit]
  )

  return {
    activeFilters,
    exportHref: `/api/activity/export${exportParams.size ? `?${exportParams.toString()}` : ''}`,
    isNavigating,
    localFilters: { ...query, search: searchDraft },
    pushParams,
    rows: pages.rows,
    loadMore: pages.loadMore,
    prefetchPage: (pageIndex: number) => {
      if (!loading) router.prefetch(hrefFor({ ...query, ...appScope, page: pageIndex + 1 }), { kind: 'full' })
    },
    resetFilters,
    removeFilter: (key: keyof AuditFilterValues) => {
      if (application && ['resourceType', 'resourceId'].includes(key)) return
      pushParams({ [key]: undefined })
    },
    setFilterValue: (key: keyof AuditFilterValues, value: string | undefined) => pushParams({ [key]: value }),
    setSearchDraft,
    setSorting: (nextSorting: SortingState) => pushParams({ page: 1, sort: serializeSortParam(nextSorting) })
  }
}
