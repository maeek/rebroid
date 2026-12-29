import { Suspense } from 'react'
import { getTranslations } from 'next-intl/server'
import { PlatformOverviewPageClient } from '@/features/platform/components/platform-overview-page-client'
import { getCurrentUser } from '@/server/auth/authorization'
import { getOrchestratorPageHealth, readOrchestratorPage } from '@/server/orchestrator/orchestrator-page-read'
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
  const [t, tPages, health] = await Promise.all([
    getTranslations('platformPages.overview'),
    getTranslations('shell.navigation.pages'),
    readOrchestratorPage(getOrchestratorPageHealth)
  ])
  if (health.ok && health.data.services.orchestrator.ok) return overview

  return (
    <PlatformRouteUnavailable
      title={tPages('administration')}
      requestId={health.ok ? undefined : health.failure.requestId}
      description={t('unavailableDescription')}
      backAction={null}
    />
  )
}
