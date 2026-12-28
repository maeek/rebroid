import { getTranslations } from 'next-intl/server'
import { FeaturesPage } from '@/features/platform/features/features-page'
import { OrchestratorPageBoundary } from '@/server/orchestrator/orchestrator-page-boundary'
import { PlatformRouteUnavailable } from '@/shared/ui/page/platform-route-unavailable'
import { loadPlatformFeatures } from './page-data.server'

export default async function PlatformFeaturesPageEntry() {
  const t = await getTranslations('platformPages.features')
  return (
    <OrchestratorPageBoundary
      load={loadPlatformFeatures}
      fallback={requestId => (
        <PlatformRouteUnavailable
          page='/admin/system/features'
          requestId={requestId}
          description={t('unavailableDescription')}
        />
      )}
    >
      {manifest => <FeaturesPage initialManifest={manifest} />}
    </OrchestratorPageBoundary>
  )
}
