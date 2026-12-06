'use client'

import { useCallback, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Notice } from '@/components/ui/notice'
import { PlatformPageRefreshButton } from '@/shared/ui/actions/platform-page-refresh-button'
import { ServiceDetailLayout } from '@/shared/ui/platform/service-detail-layout'
import { CastingSessionsSection } from './casting-sessions-section'
import { CastingSidecarServiceSection } from './casting-sidecar-service-section'
import { useCastingSidecarController } from './use-casting-sidecar-controller'
import type { CastingApplication } from './casting-sidecar-utils'
import type { DisplaySidecarSession, ServiceHealth } from '@/shared/contracts/diagnostics'

export const CastingSettingsPageClient = ({
  initialHealth,
  containerId,
  initialSessions,
  applications,
  owners,
  loading = false
}: {
  loading?: boolean
  initialHealth: ServiceHealth
  containerId?: string
  initialSessions: DisplaySidecarSession[] | null
  applications: CastingApplication[]
  owners: Array<{ id: string; name: string }>
}) => {
  const [refreshKey, setRefreshKey] = useState(0)
  const [isRefreshing, setIsRefreshing] = useState(false)
  const [isRefreshingPage, startRefresh] = useTransition()
  const router = useRouter()
  const [refreshResult, setRefreshResult] = useState({ version: 0, succeeded: false })
  const completeRefresh = useCallback((succeeded: boolean) => {
    setIsRefreshing(false)
    setRefreshResult(previous => ({ version: previous.version + 1, succeeded }))
  }, [])
  const controller = useCastingSidecarController({
    initialHealth,
    initialSessions,
    applications,
    refreshKey,
    onRefreshComplete: completeRefresh
  })

  const refreshPage = () => startRefresh(() => router.refresh())
  const refresh = () => {
    setIsRefreshing(true)
    setRefreshKey(current => current + 1)
    refreshPage()
  }

  return (
    <ServiceDetailLayout
      title='Managed display service'
      navigation={{ section: { label: 'Administration', href: '/admin' } }}
      health={controller.health}
      loading={loading}
      gridToolbar
      refresh={
        <PlatformPageRefreshButton
          refreshResult={refreshResult}
          disabled={loading}
          isRefreshing={isRefreshing || isRefreshingPage}
          onRefresh={refresh}
        />
      }
    >
      <CastingSidecarServiceSection
        loading={loading}
        health={controller.health}
        containerId={isRefreshingPage || controller.busy === 'restart' ? undefined : containerId}
        busy={controller.busy}
        activeSessionCount={controller.activeManagedSessions}
        onRestart={() => controller.restartSidecar().then(refreshPage)}
      />
      {!loading && !controller.sessionsKnown && (controller.health.ok || controller.sessions.length > 0) && (
        <Notice
          tone='warning'
          title={controller.sessions.length ? 'Showing previously reported sessions' : 'Viewer sessions unavailable'}
          description='Refresh Display service to check which viewers are still connected.'
        />
      )}
      {loading || (controller.health.ok && controller.sessionsKnown) || controller.sessions.length > 0 ? (
        <CastingSessionsSection
          loading={loading}
          controller={controller}
          applications={applications}
          owners={owners}
        />
      ) : null}
    </ServiceDetailLayout>
  )
}
