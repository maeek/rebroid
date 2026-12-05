import type { ReactNode } from 'react'
import { PlatformOverviewPageClient } from '@/features/platform/components/platform-overview-page-client'
import { getCurrentUser } from '@/server/auth/authorization'
import { OrchestratorPageBoundary } from '@/server/orchestrator/orchestrator-page-boundary'
import { PlatformRouteUnavailable } from '@/shared/ui/page/platform-route-unavailable'

export const PlatformOverviewPageEntry = async ({ creationActions }: { creationActions?: ReactNode }) => {
  const user = await getCurrentUser()
  const overview = (
    <PlatformOverviewPageClient
      ownerId={user.id}
      administrator={user.isPlatformAdmin}

      creationActions={creationActions}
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
          description='App failures, active operations, and platform capacity.'
          backAction={null}
        />
      )}
    >
      {() => overview}
    </OrchestratorPageBoundary>
  )
}
