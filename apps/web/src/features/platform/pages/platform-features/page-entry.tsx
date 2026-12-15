import { Suspense } from 'react'
import { useTranslations } from 'next-intl'
import { FeaturesPage, FeaturesPageLoading } from '@/features/platform/features/features-page'
import { OrchestratorPageBoundary } from '@/server/orchestrator/orchestrator-page-boundary'
import { PlatformRouteUnavailable } from '@/shared/ui/page/platform-route-unavailable'
import { loadPlatformFeatures } from './page-data.server'

const PlatformFeaturesContent = () => {
  const t = useTranslations('platformPages.features')
  const pages = useTranslations('shell.navigation.pages')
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
