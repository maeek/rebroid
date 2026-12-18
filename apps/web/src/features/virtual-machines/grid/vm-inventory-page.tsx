'use client'

import { useCallback, useState, type ReactNode } from 'react'
import { useQueryClient, type QueryKey } from '@tanstack/react-query'
import { PlatformPageRefreshButton } from '@/shared/ui/actions/platform-page-refresh-button'
import { CompactPageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import type { useInventoryRefresh } from '@/hooks/use-router-refresh'
import type { PageBreadcrumbItem } from '@/shared/ui/page/page-breadcrumbs'

/**
 * Re-reads cached queries on request, shaped for `PlatformPageRefreshButton`: it confirms once `version` (the data the
 * page shows) changes after the queries settle.
 */
export const useQueriesRefresh = (queryKeys: readonly QueryKey[], version: unknown) => {
  const queryClient = useQueryClient()
  const [isRefreshing, setRefreshing] = useState(false)
  const onRefresh = useCallback(() => {
    setRefreshing(true)
    void Promise.allSettled(queryKeys.map(queryKey => queryClient.invalidateQueries({ queryKey }))).finally(() =>
      setRefreshing(false)
    )
  }, [queryClient, queryKeys])
  return { isRefreshing, onRefresh, refreshResult: { version, succeeded: true } }
}

/**
 * A Virtual machines administration page as Docker's inventory pages draw it: the breadcrumb row ends with Refresh,
 * the grid's Filters sit beside it, and the grid fills the rest of the page.
 */
export const VmInventoryPage = ({
  section,
  title,
  description,
  actions,
  refresh,
  children
}: {
  section: PageBreadcrumbItem
  title: string
  description: string
  actions?: ReactNode
  /** Absent while the page is loading: the button then shows disabled. `false` leaves the button out. */
  refresh?: ReturnType<typeof useInventoryRefresh> | false
  children: ReactNode
}) => (
  <StandardPage
    gridToolbar
    className='gap-2'
  >
    <CompactPageHeader
      section={section}
      title={title}
      description={description}
      actions={actions}
      breadcrumbRefresh={
        refresh === false ? undefined : (
          <PlatformPageRefreshButton
            disabled={!refresh}
            isRefreshing={refresh?.isRefreshing}
            refreshResult={refresh?.refreshResult}
            onRefresh={refresh?.onRefresh ?? (() => undefined)}
          />
        )
      }
    />
    <PageContent>{children}</PageContent>
  </StandardPage>
)
