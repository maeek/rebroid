import { Suspense } from 'react'
import { getTranslations } from 'next-intl/server'
import { OrchestratorPageBoundary } from '@/server/orchestrator/orchestrator-page-boundary'
import { PlatformRouteUnavailable } from '@/shared/ui/page/platform-route-unavailable'
import { CastingSettingsPageClient } from '../../casting-settings-page-client'
import { loadCastingPageData } from './page-data.server'
import { CastingPageLoading } from './page-skeleton'

const CastingPageContent = async () => {
  const [t, tShell] = await Promise.all([
    getTranslations('settingsCasting.displayService'),
    getTranslations('shell.navigation.sections')
  ])
  return (
    <OrchestratorPageBoundary
      load={loadCastingPageData}
      fallback={requestId => (
        <PlatformRouteUnavailable
          requestId={requestId}
          title={t('title')}
          description={t('unavailableDescription')}
          section={{ label: tShell('administration'), href: '/admin' }}
        />
      )}
    >
      {({ applications, owners, sessions, sidecarHealth, containerId }) => (
        <CastingSettingsPageClient
          initialHealth={sidecarHealth}
          containerId={containerId}
          initialSessions={sessions}
          applications={applications}
          owners={owners}
        />
      )}
    </OrchestratorPageBoundary>
  )
}

export function CastingPageEntry() {
  return (
    <Suspense fallback={<CastingPageLoading />}>
      <CastingPageContent />
    </Suspense>
  )
}
