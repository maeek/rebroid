import { Suspense } from 'react'
import { getTranslations } from 'next-intl/server'
import { PlatformOverviewPageClient } from '@/features/platform/components/platform-overview-page-client'
import { getCurrentUser } from '@/server/auth/authorization'
import { OrchestratorPageBoundary } from '@/server/orchestrator/orchestrator-page-boundary'
import { PlatformRouteUnavailable } from '@/shared/ui/page/platform-route-unavailable'
import { loadOverviewAddDevice } from './creation-actions'
import { OverviewAlertsSlot } from './overview-alerts-slot'

export const PlatformOverviewPageEntry = async () => {
  const [user, addDevice] = await Promise.all([getCurrentUser(), loadOverviewAddDevice()])
  const overview = (
    <PlatformOverviewPageClient
      ownerId={user.id}
      administrator={user.isPlatformAdmin}
      addDevice={addDevice}
      alerts={
        user.isPlatformAdmin ? (
          // No fallback: most of the time there is nothing to show, so a placeholder would only collapse.
          <Suspense fallback={null}>
            <OverviewAlertsSlot />
          </Suspense>
        ) : undefined
      }
    />
  )
  if (!user.isPlatformAdmin) return overview
  const [t, tPages] = await Promise.all([
    getTranslations('platformPages.overview'),
    getTranslations('shell.navigation.pages')
  ])

  return (
    <OrchestratorPageBoundary
      load={() => Promise.resolve(null)}
      fallback={requestId => (
        <PlatformRouteUnavailable
          title={tPages('administration')}
          requestId={requestId}
          description={t('unavailableDescription')}
          backAction={null}
        />
      )}
    >
      {() => overview}
    </OrchestratorPageBoundary>
  )
}
