import type { ReactNode } from 'react'
import { PlatformOverviewLayout } from '@/features/platform/components/platform-overview-layout'
import { PlatformOverviewPageClient } from '@/features/platform/components/platform-overview-page-client'
import { getCurrentUser } from '@/server/auth/authorization'
import { OrchestratorPageBoundary } from '@/server/orchestrator/orchestrator-page-boundary'
import { PlatformRouteUnavailable } from '@/shared/ui/page/platform-route-unavailable'

export const PlatformOverviewPageEntry = async ({ shortcuts }: { shortcuts: ReactNode }) => {
  const user = await getCurrentUser()
  if (!user.isPlatformAdmin) return <PlatformOverviewLayout shortcuts={shortcuts} />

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
      {() => <PlatformOverviewPageClient shortcuts={shortcuts} />}
    </OrchestratorPageBoundary>
  )
}
