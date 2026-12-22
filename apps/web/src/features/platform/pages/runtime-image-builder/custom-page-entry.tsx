import { getTranslations } from 'next-intl/server'
import { OrchestratorPageBoundary } from '@/server/orchestrator/orchestrator-page-boundary'
import { PlatformRouteUnavailable } from '@/shared/ui/page/platform-route-unavailable'
import { RuntimeImageBuilderPageClient } from './page-client'
import { loadRuntimeImageBuilderPageData } from './page-data.server'

export const CustomRuntimeImageBuilderPageEntry = async () => {
  const t = await getTranslations('platformImageBuilder.page')
  return (
    <OrchestratorPageBoundary
      load={loadRuntimeImageBuilderPageData}
      fallback={requestId => (
        <PlatformRouteUnavailable
          page='/admin/docker/images/build/custom'
          requestId={requestId}
          description={t('customUnavailableDescription')}
        />
      )}
    >
      {data => <RuntimeImageBuilderPageClient {...data} />}
    </OrchestratorPageBoundary>
  )
}
