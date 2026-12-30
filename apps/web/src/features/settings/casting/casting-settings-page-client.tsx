'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { Notice } from '@/components/ui/notice'
import { useRefreshResult } from '@/hooks/use-refresh-action'
import { useRouterRefresh } from '@/hooks/use-router-refresh'
import { useStreamed } from '@/hooks/use-streamed'
import { PlatformPageRefreshButton } from '@/shared/ui/actions/platform-page-refresh-button'
import { ServiceDetailLayout } from '@/shared/ui/platform/service-detail-layout'
import { CastingSessionsSection } from './casting-sessions-section'
import { CastingSidecarServiceSection } from './casting-sidecar-service-section'
import { useCastingSidecarController } from './use-casting-sidecar-controller'
import type { CastingApplication } from './casting-sidecar-utils'
import type { DisplaySidecarSession, ServiceContainer, ServiceHealth } from '@/shared/contracts/diagnostics'
import type { Streamed } from '@/shared/model/streamed'

export const CastingSettingsPageClient = ({
  initialHealth,
  container: containerSource,
  sessions: sessionsSource,
  applications,
  owners,
  loading = false
}: {
  loading?: boolean
  initialHealth: ServiceHealth
  container?: Streamed<ServiceContainer | undefined>
  /** Null when they could not be read. */
  sessions?: Streamed<DisplaySidecarSession[] | null>
  applications: CastingApplication[]
  owners: Array<{ id: string; name: string }>
}) => {
  const t = useTranslations('settingsCasting.displayService')
  const [refreshKey, setRefreshKey] = useState(0)
  const { refreshing: isRefreshing, refreshResult, start: startRefresh, complete: completeRefresh } = useRefreshResult()
  const { isRefreshing: isRefreshingPage, refresh: refreshPage } = useRouterRefresh()
  const { data: initialSessions } = useStreamed(sessionsSource)
  const { data: container } = useStreamed(containerSource)
  const controller = useCastingSidecarController({
    initialHealth,
    initialSessions,
    applications,
    refreshKey,
    onRefreshComplete: completeRefresh
  })
  const waiting = loading || controller.sessionsLoading

  // While the service restarts or a session is stopped, that is what the page is about.
  const sessionsUnknown =
    !waiting &&
    !controller.busy &&
    !controller.sessionsKnown &&
    (controller.health.ok || controller.sessions.length > 0)

  const refresh = () => {
    startRefresh()
    setRefreshKey(current => current + 1)
    refreshPage()
  }

  return (
    <ServiceDetailLayout
      page='/admin/android/display'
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
      {sessionsUnknown ? (
        <Notice
          tone='warning'
          title={controller.sessions.length ? t('previousSessionsTitle') : t('sessionsUnavailableTitle')}
          description={t('sessionsUnknownDescription')}
          retry={{ onRetry: refresh, pending: isRefreshing || isRefreshingPage }}
        />
      ) : null}
      <CastingSidecarServiceSection
        loading={loading}
        health={controller.health}
        containerId={isRefreshingPage || controller.busy === 'restart' ? undefined : container?.id}
        busy={controller.busy}
        activeSessionCount={controller.activeManagedSessions}
        onRestart={() => controller.restartSidecar().then(refreshPage)}
      />
      {waiting || (controller.health.ok && controller.sessionsKnown) || controller.sessions.length > 0 ? (
        <CastingSessionsSection
          loading={waiting}
          controller={controller}
          applications={applications}
          owners={owners}
        />
      ) : null}
    </ServiceDetailLayout>
  )
}
