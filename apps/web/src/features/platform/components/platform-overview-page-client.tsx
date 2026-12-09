'use client'

import { useCallback, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useRouter } from 'next/navigation'
import { OverviewAddDeviceButton } from '@/features/platform/pages/platform-overview/creation-buttons'
import { PlatformPageRefreshButton } from '@/shared/ui/actions/platform-page-refresh-button'
import { OverviewStatus } from './overview-status'
import { PlatformActivityContent, platformActivityQueryKey, usePlatformActivity } from './platform-activity'
import { PlatformOverviewLayout } from './platform-overview-layout'
import { PlatformQuickGlanceSection } from './platform-quick-glance-section'
import {
  PlatformRecentAppsContent,
  recentlyOpenedAppsQueryKey,
  useRecentApps,
  type OverviewAddDevice
} from './platform-recent-apps'
import { PlatformWorkflowRunsContent } from './platform-workflow-runs'
import { platformOperationsQueryKey, usePlatformOperations } from './use-platform-operations'

export const PlatformOverviewPageClient = ({
  administrator,
  ownerId,
  addDevice
}: {
  ownerId: string
  administrator: boolean
  addDevice?: OverviewAddDevice | null
}) => {
  const router = useRouter()
  const queryClient = useQueryClient()
  const recent = useRecentApps(ownerId)
  const operations = usePlatformOperations(administrator)
  const activity = usePlatformActivity(administrator)
  const [refreshKey, setRefreshKey] = useState(0)
  const [pendingRefreshes, setPendingRefreshes] = useState(0)
  const [refreshResult, setRefreshResult] = useState({ version: 0, succeeded: false })
  const batch = useRef({ pending: 0, succeeded: true })
  const completeRefresh = useCallback((succeeded: boolean) => {
    const current = batch.current
    if (current.pending === 0) return
    current.succeeded &&= succeeded
    current.pending -= 1
    setPendingRefreshes(current.pending)
    if (current.pending === 0) {
      setRefreshResult(previous => ({ version: previous.version + 1, succeeded: current.succeeded }))
    }
  }, [])

  const refresh = () => {
    router.refresh()
    // The queries refresh together; capacity polls through its own store and reports back separately.
    const pending = administrator ? 2 : 1
    batch.current = { pending, succeeded: true }
    setPendingRefreshes(pending)
    const keys = administrator
      ? [recentlyOpenedAppsQueryKey(ownerId), platformOperationsQueryKey, platformActivityQueryKey]
      : [recentlyOpenedAppsQueryKey(ownerId)]
    void Promise.all(keys.map(queryKey => queryClient.invalidateQueries({ queryKey }, { throwOnError: true }))).then(
      () => completeRefresh(true),
      () => completeRefresh(false)
    )
    if (administrator) setRefreshKey(current => current + 1)
  }

  const updatedAt = administrator
    ? operations.snapshot && Date.parse(operations.snapshot.collectedAt)
    : recent.dataUpdatedAt
  return (
    <PlatformOverviewLayout
      status={
        <OverviewStatus
          administrator={administrator}
          snapshot={operations.snapshot}
          apps={recent.data}
          updatedAt={updatedAt || undefined}
          loading={administrator ? operations.loading : recent.isPending}
          error={administrator ? operations.error : recent.isError}
        />
      }
      actions={
        <>
          <PlatformPageRefreshButton
            refreshResult={refreshResult}
            isRefreshing={pendingRefreshes > 0}
            onRefresh={refresh}
          />
          <OverviewAddDeviceButton action={addDevice} />
        </>
      }
      devices={
        <PlatformRecentAppsContent
          apps={recent.data}
          addDevice={addDevice}
          loading={recent.isPending}
          error={recent.isError}
        />
      }
      activity={
        administrator && (
          <PlatformActivityContent
            items={activity.data}
            loading={activity.isPending}
            error={activity.isError}
          />
        )
      }
      runs={
        administrator &&
        operations.snapshot?.activeRunCount !== null && (
          <PlatformWorkflowRunsContent
            snapshot={operations.snapshot}
            loading={operations.loading}
            error={operations.error}
            requestId={operations.requestId}
          />
        )
      }
      capacity={
        administrator && (
          <PlatformQuickGlanceSection
            refreshKey={refreshKey}
            onRefreshComplete={completeRefresh}
          />
        )
      }
    />
  )
}
