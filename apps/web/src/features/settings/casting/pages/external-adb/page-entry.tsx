import { Suspense } from 'react'
import { getTranslations } from 'next-intl/server'
import { OrchestratorPageBoundary } from '@/server/orchestrator/orchestrator-page-boundary'
import { PlatformRouteUnavailable } from '@/shared/ui/page/platform-route-unavailable'
import { ExternalAdbPageClient, ExternalAdbPageLoading } from './page-client'
import { loadExternalAdbPageData } from './page-data.server'

const ExternalAdbPageContent = async () => {
  const [t, tShell] = await Promise.all([
    getTranslations('settingsCasting.externalAdb'),
    getTranslations('shell.navigation.sections')
  ])
  return (
    <OrchestratorPageBoundary
      load={loadExternalAdbPageData}
      fallback={requestId => (
        <PlatformRouteUnavailable
          requestId={requestId}
          title={t('title')}
          description={t('unavailableDescription')}
          section={{ label: tShell('administration'), href: '/admin' }}
        />
      )}
    >
      {data => <ExternalAdbPageClient {...data} />}
    </OrchestratorPageBoundary>
  )
}

export const ExternalAdbPageEntry = () => (
  <Suspense fallback={<ExternalAdbPageLoading />}>
    <ExternalAdbPageContent />
  </Suspense>
)
