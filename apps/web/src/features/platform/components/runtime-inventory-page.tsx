'use client'

import type { ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { PlatformPageRefreshButton } from '@/shared/ui/actions/platform-page-refresh-button'
import { ListPageProvider } from '@/shared/ui/page/list-page-context'
import { PageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { PlatformRouteUnavailable } from '@/shared/ui/page/platform-route-unavailable'
import type { useInventoryPage } from '../hooks/use-inventory-page'
import type { RuntimeInventoryResource } from '../pages/runtime-inventory-page-headers'

/** The frame of a list of Docker resources, or what the page shows while Docker does not answer. */
export const RuntimeInventoryPage = ({
  resource,
  actions,
  page: { failure, refresh },
  children
}: {
  resource: RuntimeInventoryResource
  actions?: ReactNode
  page: Pick<ReturnType<typeof useInventoryPage>, 'failure' | 'refresh'>
  children: ReactNode
}) => {
  const t = useTranslations('platformPages.runtimeInventory')
  if (failure) {
    return (
      <PlatformRouteUnavailable
        page={`/admin/docker/${resource}`}
        description={t(`${resource}.description`)}
        requestId={failure.requestId}
        engineUnavailable={failure.engineUnavailable}
      />
    )
  }
  return (
    <StandardPage
      gridToolbar
      className='gap-2'
    >
      <PageHeader
        page={`/admin/docker/${resource}`}
        description={t(`${resource}.description`)}
        actions={actions}
      />
      <ListPageProvider
        refresh={
          <PlatformPageRefreshButton
            isRefreshing={refresh.isRefreshing}
            refreshResult={refresh.refreshResult}
            onRefresh={refresh.onRefresh}
          />
        }
      >
        <PageContent>{children}</PageContent>
      </ListPageProvider>
    </StandardPage>
  )
}
