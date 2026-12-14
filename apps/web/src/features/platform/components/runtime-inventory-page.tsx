'use client'

import type { ReactNode } from 'react'
import { PlatformPageRefreshButton } from '@/shared/ui/actions/platform-page-refresh-button'
import { PageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { runtimeInventoryPageHeaders } from '../pages/runtime-inventory-page-headers'
import type { useInventoryRefresh } from '@/hooks/use-router-refresh'

export const RuntimeInventoryPage = ({
  resource,
  actions,
  refresh,
  children
}: {
  resource: keyof typeof runtimeInventoryPageHeaders
  actions?: ReactNode
  refresh?: ReturnType<typeof useInventoryRefresh>
  children: ReactNode
}) => (
  <StandardPage
    gridToolbar
    className='gap-2'
  >
    <PageHeader
      section={{ label: 'Docker' }}
      {...runtimeInventoryPageHeaders[resource]}
      actions={actions}
      breadcrumbRefresh={
        <PlatformPageRefreshButton
          disabled={!refresh}
          isRefreshing={refresh?.isRefreshing}
          refreshResult={refresh?.refreshResult}
          onRefresh={refresh?.onRefresh ?? (() => undefined)}
        />
      }
    />
    <PageContent>{children}</PageContent>
  </StandardPage>
)
