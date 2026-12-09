'use client'

import { PlatformPageRefreshButton } from '@/shared/ui/actions/platform-page-refresh-button'
import { OverviewStatus } from './overview-status'
import { PlatformActivityContent } from './platform-activity'
import { PlatformOverviewLayout } from './platform-overview-layout'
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
    actions={loadingRefresh}
    devices={<PlatformRecentAppsContent loading />}
    activity={<PlatformActivityContent loading />}
    runs={<PlatformWorkflowRunsContent loading />}
    capacity={<PlatformCapacityContent loading />}
  />
)

// The loading boundary renders before the account's role is available.
export const OverviewLandingSkeleton = () => (
  <PlatformOverviewLayout
    status={loadingStatus}
    actions={loadingRefresh}
    devices={<PlatformRecentAppsContent loading />}
  />
)
