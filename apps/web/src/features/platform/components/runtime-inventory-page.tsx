'use client'

import type { ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { PlatformPageRefreshButton } from '@/shared/ui/actions/platform-page-refresh-button'
import { PageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import type { RuntimeInventoryResource } from '../pages/runtime-inventory-page-headers'
import type { useInventoryRefresh } from '@/hooks/use-router-refresh'

export const RuntimeInventoryPage = ({
  resource,
  actions,
  refresh,
  children
}: {
  resource: RuntimeInventoryResource
  actions?: ReactNode
  refresh?: ReturnType<typeof useInventoryRefresh>
  children: ReactNode
}) => {
  const t = useTranslations('platformPages.runtimeInventory')
  return (
    <StandardPage
      gridToolbar
      className='gap-2'
    >
      <PageHeader
        section={{ label: 'Docker' }}
        title={t(`${resource}.title`)}
        description={t(`${resource}.description`)}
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
}
