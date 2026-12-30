'use client'

import type { ReactNode } from 'react'
import { useQueryClient, type QueryKey } from '@tanstack/react-query'
import { useRefreshAction } from '@/hooks/use-refresh-action'
import { PlatformPageRefreshButton } from '@/shared/ui/actions/platform-page-refresh-button'
import { ListPageProvider } from '@/shared/ui/page/list-page-context'
import { CompactPageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import type { useInventoryRefresh } from '@/hooks/use-router-refresh'
import type { AppPath } from '@/shared/navigation/pages'

/** Reads a cached query again on request, shaped for `PlatformPageRefreshButton`. */
export const useQueryRefresh = (queryKey: QueryKey) => {
  const queryClient = useQueryClient()
  const { refreshing, refresh, refreshResult } = useRefreshAction(() =>
    queryClient.invalidateQueries({ queryKey }, { throwOnError: true }).then(
      () => true,
      () => false
    )
  )
  return { isRefreshing: refreshing, onRefresh: () => void refresh(), refreshResult }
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
