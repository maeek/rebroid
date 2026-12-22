import { getTranslations } from 'next-intl/server'
import { OrchestratorPageBoundary } from '@/server/orchestrator/orchestrator-page-boundary'
import { PlatformRouteUnavailable } from '@/shared/ui/page/platform-route-unavailable'
import { RuntimeGappsImageBuilderPageClient } from './gapps-page-client'
import { loadRuntimeGappsBuilderPageData } from './gapps-page-data.server'

export const RuntimeImageBuilderPageEntry = async ({ uploadedApkId }: { uploadedApkId?: string } = {}) => {
  const t = await getTranslations('platformImageBuilder.page')
  return (
    <OrchestratorPageBoundary
      load={loadRuntimeGappsBuilderPageData}
      fallback={(requestId, engineUnavailable) => (
        <PlatformRouteUnavailable
          page='/admin/docker/images/build'
          requestId={requestId}
          engineUnavailable={engineUnavailable}
          description={t('gappsUnavailableDescription')}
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
