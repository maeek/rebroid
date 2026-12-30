'use client'

import { useCallback, useRef, useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import {
  OverviewAlertSummaryProvider,
  overviewAlertsQueryKey,
  type OverviewAlertSummary
} from '@/features/platform/pages/platform-overview/ui/overview-alerts'
import { useSystemResources } from '@/features/platform/system/use-system-resources'
import { useFailureText } from '@/hooks/use-failure-text'
import { useRefreshResult } from '@/hooks/use-refresh-action'
import { useFeatureFlags } from '@/shared/model/features/feature-flags-context'
import { PlatformPageRefreshButton } from '@/shared/ui/actions/platform-page-refresh-button'
import { OverviewStaleNotice, type OverviewPart } from './overview-stale-notice'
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
  addDevice,
  alerts
}: {
  ownerId: string
  administrator: boolean
  addDevice?: OverviewAddDevice | null
  /** Streamed in by the server for administrators. */
  alerts?: ReactNode
}) => {
  const t = useTranslations('platform.overview.capacity')
  const failureText = useFailureText()
  const [alertSummary, setAlertSummary] = useState<OverviewAlertSummary | null>(null)
  const router = useRouter()
  const queryClient = useQueryClient()
  const recent = useRecentApps(ownerId)
  const operations = usePlatformOperations(administrator)
  const activity = usePlatformActivity(administrator)
  const capacity = useSystemResources({ enabled: administrator })
  const { isFeatureEnabled } = useFeatureFlags()
  const [pendingRefreshes, setPendingRefreshes] = useState(0)
  const { refreshResult, complete: completeBatch } = useRefreshResult()
  const batch = useRef({ pending: 0, succeeded: true })
  const completeRefresh = useCallback(
    (succeeded: boolean) => {
      const current = batch.current
      if (current.pending === 0) return
      current.succeeded &&= succeeded
      current.pending -= 1
      setPendingRefreshes(current.pending)
      if (current.pending === 0) completeBatch(current.succeeded)
    },
    [completeBatch]
  )

  const refresh = () => {
    router.refresh()
    // The queries refresh together; capacity polls through its own store and reports back separately.
    const pending = administrator ? 2 : 1
    batch.current = { pending, succeeded: true }
    setPendingRefreshes(pending)
    const keys = administrator
      ? [
          recentlyOpenedAppsQueryKey(ownerId),
          platformOperationsQueryKey,
          platformActivityQueryKey,
          overviewAlertsQueryKey
        ]
      : [recentlyOpenedAppsQueryKey(ownerId)]
    void Promise.all(keys.map(queryKey => queryClient.invalidateQueries({ queryKey }, { throwOnError: true }))).then(
      () => completeRefresh(true),
      () => completeRefresh(false)
    )
    if (administrator)
      void capacity.mutate({ throwOnError: true }).then(
        () => completeRefresh(true),
        () => completeRefresh(false)
      )
  }

  const capacityStale = Boolean(
    capacity.error && capacity.data && !capacity.data.unavailable && !capacity.engineLeftOut
  )
  const staleParts: OverviewPart[] = []
  if (recent.isError && recent.data?.length) staleParts.push('recent')
  if (activity.isError && activity.data?.length) staleParts.push('activity')
  if (capacityStale) staleParts.push('capacity')

  const updatedAt = administrator
    ? operations.snapshot && Date.parse(operations.snapshot.collectedAt)
    : recent.dataUpdatedAt
  return (
    <OverviewAlertSummaryProvider value={setAlertSummary}>
      <PlatformOverviewLayout
        status={
          <OverviewStatus
            administrator={administrator}
            snapshot={operations.snapshot}
            alerts={alertSummary}
            apps={recent.data}
            updatedAt={updatedAt || undefined}
            loading={administrator ? operations.loading : recent.isPending}
            error={administrator ? operations.error : recent.isError}
          />
        }
        refresh={
          <PlatformPageRefreshButton
            refreshResult={refreshResult}
            isRefreshing={pendingRefreshes > 0}
            onRefresh={refresh}
          />
        }
        notice={
          // Everyone else reads it in the status line, which stands for the machines alone there.
          administrator && (
            <OverviewStaleNotice
              parts={staleParts}
              details={capacityStale ? failureText.message(capacity.error, t('loadError')) : null}
              retry={{ onRetry: refresh, pending: pendingRefreshes > 0 }}
            />
          )
        }
        alerts={alerts}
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
          administrator &&
          !capacity.engineLeftOut && (
            <PlatformQuickGlanceSection
              data={capacity.data}
              error={capacity.error}
            />
          )
        }
        diagnostics={isFeatureEnabled('feature.docker')}
      />
    </OverviewAlertSummaryProvider>
  )
}
