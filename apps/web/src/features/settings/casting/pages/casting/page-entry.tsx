import { getTranslations } from 'next-intl/server'
import { OrchestratorPageBoundary } from '@/server/orchestrator/orchestrator-page-boundary'
import { PlatformRouteUnavailable } from '@/shared/ui/page/platform-route-unavailable'
import { CastingSettingsPageClient } from '../../casting-settings-page-client'
import { loadCastingPageData } from './page-data.server'

export const CastingPageEntry = async () => {
  const t = await getTranslations('settingsCasting.displayService')
  return (
    <OrchestratorPageBoundary
      load={loadCastingPageData}
      fallback={requestId => (
        <PlatformRouteUnavailable
          page='/admin/android/display'
          requestId={requestId}
          description={t('unavailableDescription')}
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
