import { getTranslations } from 'next-intl/server'
import { OrchestratorPageBoundary } from '@/server/orchestrator/orchestrator-page-boundary'
import { PlatformRouteUnavailable } from '@/shared/ui/page/platform-route-unavailable'
import { RuntimeGappsImageBuilderPageClient } from './gapps-page-client'
import { loadRuntimeGappsBuilderPageData } from './gapps-page-data.server'

export const RuntimeImageBuilderPageEntry = async ({ uploadedApkId }: { uploadedApkId?: string } = {}) => {
  const [t, pages] = await Promise.all([
    getTranslations('platformImageBuilder.page'),
    getTranslations('shell.navigation.pages')
  ])
  return (
    <OrchestratorPageBoundary
      load={loadRuntimeGappsBuilderPageData}
      fallback={requestId => (
        <PlatformRouteUnavailable
          requestId={requestId}
          title={t('gappsTitle')}
          description={t('gappsUnavailableDescription')}
          section={{ label: pages('docker') }}
          trail={[{ label: pages('images'), href: '/runtime/images' }]}
          breadcrumbLabel={t('breadcrumb')}
        />
      )}
    >
      {data => (
        <RuntimeGappsImageBuilderPageClient
          {...data}
          uploadedApkId={uploadedApkId}
        />
      )}
    </OrchestratorPageBoundary>
  )
}
