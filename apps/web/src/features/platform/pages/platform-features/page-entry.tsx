import { Suspense } from 'react'
import { getTranslations } from 'next-intl/server'
import { FeaturesPage, FeaturesPageLoading } from '@/features/platform/features/features-page'
import { OrchestratorPageBoundary } from '@/server/orchestrator/orchestrator-page-boundary'
import { PlatformRouteUnavailable } from '@/shared/ui/page/platform-route-unavailable'
import { loadPlatformFeatures } from './page-data.server'

const PlatformFeaturesContent = async () => {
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

export default function PlatformFeaturesPageEntry() {
  return (
    <Suspense fallback={<FeaturesPageLoading />}>
      <PlatformFeaturesContent />
    </Suspense>
  )
}
