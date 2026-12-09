import { PlatformOverviewPageClient } from '@/features/platform/components/platform-overview-page-client'
import { getCurrentUser } from '@/server/auth/authorization'
import { OrchestratorPageBoundary } from '@/server/orchestrator/orchestrator-page-boundary'
import { PlatformRouteUnavailable } from '@/shared/ui/page/platform-route-unavailable'
import { loadOverviewAddDevice } from './creation-actions'

export const PlatformOverviewPageEntry = async () => {
  const [user, addDevice] = await Promise.all([getCurrentUser(), loadOverviewAddDevice()])
  const overview = (
    <PlatformOverviewPageClient
      ownerId={user.id}
      administrator={user.isPlatformAdmin}
      addDevice={addDevice}
    />
  )
  if (!user.isPlatformAdmin) return overview

  return (
    <OrchestratorPageBoundary
      load={() => Promise.resolve(null)}
      fallback={requestId => (
        <PlatformRouteUnavailable
          requestId={requestId}
          title='Overview'
          description='Device health, recent activity, workflow runs and capacity.'
          backAction={null}
        />
      )}
    >
      {() => overview}
    </OrchestratorPageBoundary>
  )
}
