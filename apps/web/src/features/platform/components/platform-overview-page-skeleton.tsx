'use client'

import { useShellUser } from '@/shared/model/shell-user-context'
import { PlatformPageRefreshButton } from '@/shared/ui/actions/platform-page-refresh-button'
import { OverviewStatus } from './overview-status'
import { PlatformActivityContent } from './platform-activity'
import { PlatformOverviewLayout } from './platform-overview-layout'
import { PlatformOverviewPageClient } from './platform-overview-page-client'
import { PlatformCapacityContent } from './platform-quick-glance-section'
import { PlatformRecentAppsContent } from './platform-recent-apps'
import { PlatformWorkflowRunsContent } from './platform-workflow-runs'

const loadingRefresh = (
  <PlatformPageRefreshButton
    disabled
    onRefresh={() => undefined}
  />
)

const loadingStatus = (
  <OverviewStatus
    administrator={false}
    loading
  />
)

export const PlatformOverviewPageSkeleton = () => (
  <PlatformOverviewLayout
    status={loadingStatus}
    refresh={loadingRefresh}
    devices={<PlatformRecentAppsContent loading />}
    activity={<PlatformActivityContent loading />}
    runs={<PlatformWorkflowRunsContent loading />}
    capacity={<PlatformCapacityContent loading />}
  />
)

/** The overview while the server looks who is there. Its panels read for themselves, so they start at once. */
export const OverviewLandingSkeleton = () => {
  const user = useShellUser()
  if (user?.id)
    return (
      <PlatformOverviewPageClient
        ownerId={user.id}
        administrator={user.isPlatformAdmin}
      />
    )
  return (
    <PlatformOverviewLayout
      status={loadingStatus}
      refresh={loadingRefresh}
      devices={<PlatformRecentAppsContent loading />}
    />
  )
}
