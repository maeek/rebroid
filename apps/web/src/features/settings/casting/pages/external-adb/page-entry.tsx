import { getTranslations } from 'next-intl/server'
import { OrchestratorPageBoundary } from '@/server/orchestrator/orchestrator-page-boundary'
import { PlatformRouteUnavailable } from '@/shared/ui/page/platform-route-unavailable'
import { ExternalAdbPageClient } from './page-client'
import { loadExternalAdbPageData } from './page-data.server'

export const ExternalAdbPageEntry = async () => {
  const t = await getTranslations('settingsCasting.externalAdb')
  return (
    <OrchestratorPageBoundary
      load={loadExternalAdbPageData}
      fallback={requestId => (
        <PlatformRouteUnavailable
          page='/admin/android/external-devices'
          requestId={requestId}
          description={t('unavailableDescription')}
        />
      )}
    >
      {data => <ExternalAdbPageClient {...data} />}
    </OrchestratorPageBoundary>
  )
}
