import { Suspense } from 'react'
import { getTranslations } from 'next-intl/server'
import { OrchestratorPageBoundary } from '@/server/orchestrator/orchestrator-page-boundary'
import { pagePath } from '@/shared/navigation/path'
import { PlatformRouteUnavailable } from '@/shared/ui/page/platform-route-unavailable'
import { RegistryApksFrame } from '../registry/registry-apks-frame'
import { ApkLibraryPageClient } from './page-client'
import { authorizeApkLibraryPage, loadApkLibraryPage } from './page-data.server'
import { ApkLibraryPageLoading } from './page-skeleton'

export async function ApkLibraryPageEntry({ canUpload, canPublish }: { canUpload: boolean; canPublish: boolean }) {
  await authorizeApkLibraryPage()
  const t = await getTranslations('applications.apks.library')
  return (
    <Suspense
      fallback={
        <RegistryApksFrame>
          <ApkLibraryPageLoading />
        </RegistryApksFrame>
      }
    >
      <OrchestratorPageBoundary
        load={loadApkLibraryPage}
        fallback={requestId => (
          <PlatformRouteUnavailable
            page='/registry/apks'
            requestId={requestId}
            description={t('loadFailed')}
            backAction={{ label: t('backToDevices'), href: pagePath('/machines') }}
          />
        )}
      >
        {data => (
          <RegistryApksFrame>
            <ApkLibraryPageClient
              initialData={data}
              canUpload={canUpload}
              canPublish={canPublish}
            />
          </RegistryApksFrame>
        )}
      </OrchestratorPageBoundary>
    </Suspense>
  )
}
