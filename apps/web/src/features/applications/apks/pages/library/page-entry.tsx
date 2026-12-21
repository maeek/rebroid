import { Suspense } from 'react'
import { getTranslations } from 'next-intl/server'
import { OrchestratorPageBoundary } from '@/server/orchestrator/orchestrator-page-boundary'
import { PlatformRouteUnavailable } from '@/shared/ui/page/platform-route-unavailable'
import { ApkLibraryPageClient } from './page-client'
import { authorizeApkLibraryPage, loadApkLibraryPage } from './page-data.server'
import { ApkLibraryPageLoading } from './page-skeleton'

export async function ApkLibraryPageEntry({ canUpload, canPublish }: { canUpload: boolean; canPublish: boolean }) {
  await authorizeApkLibraryPage()
  const t = await getTranslations('applications.apks.library')
  return (
    <Suspense fallback={<ApkLibraryPageLoading />}>
      <OrchestratorPageBoundary
        load={loadApkLibraryPage}
        fallback={requestId => (
          <PlatformRouteUnavailable
            requestId={requestId}
            title={t('title')}
            description={t('loadFailed')}
            backAction={{ label: t('backToDevices'), href: '/machines' }}
          />
        )}
      >
        {data => (
          <ApkLibraryPageClient
            initialData={data}
            canUpload={canUpload}
            canPublish={canPublish}
          />
        )}
      </OrchestratorPageBoundary>
    </Suspense>
  )
}
