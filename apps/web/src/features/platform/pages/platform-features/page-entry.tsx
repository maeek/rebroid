import { Suspense } from 'react'
import { getTranslations } from 'next-intl/server'
import { FeaturesPage, FeaturesPageLoading } from '@/features/platform/features/features-page'
import { OrchestratorPageBoundary } from '@/server/orchestrator/orchestrator-page-boundary'
import { PlatformRouteUnavailable } from '@/shared/ui/page/platform-route-unavailable'
import { loadPlatformFeatures } from './page-data.server'

const PlatformFeaturesContent = async () => {
  const [t, pages] = await Promise.all([
    getTranslations('platformPages.features'),
    getTranslations('shell.navigation.pages')
  ])
  return (
    <OrchestratorPageBoundary
      load={loadPlatformFeatures}
      fallback={requestId => (
        <PlatformRouteUnavailable
          requestId={requestId}
          title={pages('featureManagement')}
          description={t('unavailableDescription')}
          section={{ label: pages('administration'), href: '/admin' }}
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
