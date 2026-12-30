'use client'

import { useCallback, useState, type ReactNode } from 'react'
import { useQueryClient, type QueryKey } from '@tanstack/react-query'
import { PlatformPageRefreshButton } from '@/shared/ui/actions/platform-page-refresh-button'
import { ListPageProvider } from '@/shared/ui/page/list-page-context'
import { CompactPageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import type { useInventoryRefresh } from '@/hooks/use-router-refresh'
import type { AppPath } from '@/shared/navigation/pages'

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
 * A Virtual machines administration page as Docker's inventory pages draw it: the grid has Refresh in its row of
 * controls and fills the rest of the page.
 */
export const VmInventoryPage = ({
  page,
  description,
  actions,
  refresh,
  children
}: {
  page: AppPath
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
      page={page}
      description={description}
      actions={actions}
    />
    <ListPageProvider
      refresh={
        refresh === false ? undefined : (
          <PlatformPageRefreshButton
            disabled={!refresh}
            isRefreshing={refresh?.isRefreshing}
            refreshResult={refresh?.refreshResult}
            onRefresh={refresh?.onRefresh ?? (() => undefined)}
          />
        )
      }
    >
      <PageContent>{children}</PageContent>
    </ListPageProvider>
  </StandardPage>
)
