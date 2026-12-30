import { Suspense } from 'react'
import { PlatformOverviewPageClient } from '@/features/platform/components/platform-overview-page-client'
import { getCurrentUser } from '@/server/auth/authorization'
import { readOutage } from '@/server/orchestrator/orchestrator-page-boundary'
import { streamed } from '@/server/streamed'
import { loadOverviewAddDevice } from './creation-actions'
import { OverviewAlertsSlot } from './overview-alerts-slot'
import { OverviewUnlessAway } from './overview-unless-away'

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
  // The panels read for themselves. All that is asked here is whether the orchestrator is there at all.
  return <OverviewUnlessAway outage={await streamed(readOutage())}>{overview}</OverviewUnlessAway>
}
