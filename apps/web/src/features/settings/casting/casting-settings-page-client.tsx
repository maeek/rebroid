'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { Notice } from '@/components/ui/notice'
import { useRefreshResult } from '@/hooks/use-refresh-action'
import { useRouterRefresh } from '@/hooks/use-router-refresh'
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
  const t = useTranslations('settingsCasting.displayService')
  const tShell = useTranslations('shell.navigation.sections')
  const [refreshKey, setRefreshKey] = useState(0)
  const { refreshing: isRefreshing, refreshResult, start: startRefresh, complete: completeRefresh } = useRefreshResult()
  const { isRefreshing: isRefreshingPage, refresh: refreshPage } = useRouterRefresh()
  const controller = useCastingSidecarController({
    initialHealth,
    initialSessions,
    applications,
    refreshKey,
    onRefreshComplete: completeRefresh
  })

  const refresh = () => {
    startRefresh()
    setRefreshKey(current => current + 1)
    refreshPage()
  }

  return (
    <ServiceDetailLayout
      title={t('title')}
      navigation={{ section: { label: tShell('administration'), href: '/admin' } }}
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
          title={controller.sessions.length ? t('previousSessionsTitle') : t('sessionsUnavailableTitle')}
          description={t('sessionsUnknownDescription')}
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
