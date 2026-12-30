'use client'

import { useCallback, useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { DockerMetricsDashboard } from '@/features/platform/metrics/docker-metrics-dashboard'
import { DockerOperationLimitsSection } from '@/features/platform/services/docker-operation-limits-section'
import { InfrastructureServiceLayout } from '@/features/platform/services/infrastructure-service-layout'
import { useRouterRefresh } from '@/hooks/use-router-refresh'
import { useStreamed } from '@/hooks/use-streamed'
import { dockerRuntimeHealth } from '@/shared/model/diagnostics/service-health'
import { useSeen } from '@/shared/model/seen-pages'
import { PlatformPageRefreshButton } from '@/shared/ui/actions/platform-page-refresh-button'
import { DockerHostsSection } from './docker-hosts-section'
import type { OrchestratorHealth } from '@/shared/contracts/diagnostics'
import type { DockerHost } from '@/shared/contracts/platform'
import type { PageRead, Streamed } from '@/shared/model/streamed'

export const DockerOverviewPageClient = ({
  health,
  hosts: hostsRead
}: {
  /** Without it the page still loads. */
  health?: Streamed<PageRead<OrchestratorHealth>>
  /** Null when they could not be read. */
  hosts?: Streamed<DockerHost[] | null>
}) => {
  const t = useTranslations('platformPages.docker')
  const [refreshKey, setRefreshKey] = useState(0)
  const { isRefreshing: refreshing, refresh: refreshPage } = useRouterRefresh()
  const [metricsRefresh, setMetricsRefresh] = useState({ pending: false, succeeded: true })
  const completeMetricsRefresh = useCallback((succeeded: boolean) => {
    setMetricsRefresh({ pending: false, succeeded })
  }, [])
  const { data: healthAnswer, current: healthIsCurrent } = useStreamed(health)
  const seenHosts = useSeen<DockerHost[]>('docker-overview-hosts', '')
  const { data: hosts, current: hostsAreCurrent } = useStreamed(hostsRead, seenHosts.seen)
  const { remember, forget } = seenHosts
  useEffect(() => {
    if (!hostsAreCurrent) return
    if (hosts) remember(hosts)
    else forget()
  }, [forget, hosts, hostsAreCurrent, remember])
  const loading = !healthAnswer
  const healthNow = healthAnswer?.ok ? healthAnswer.data : null
  const reachable = healthNow?.services.orchestrator.ok === true
  // The metrics and limits have reads of their own, which start before the health is known.
  const canReadDiagnostics = loading || reachable
  const refresh = () => {
    refreshPage()
    if (canReadDiagnostics) {
      setMetricsRefresh({ pending: true, succeeded: false })
      setRefreshKey(value => value + 1)
    }
  }
  return (
    <InfrastructureServiceLayout
      serviceId='docker'
      actions={
        <PlatformPageRefreshButton
          refreshResult={{ version: healthNow, succeeded: reachable && metricsRefresh.succeeded }}
          isRefreshing={refreshing || !healthIsCurrent || (canReadDiagnostics && metricsRefresh.pending)}
          onRefresh={refresh}
        />
      }
      loading={loading}
      health={healthNow && reachable ? dockerRuntimeHealth(healthNow) : undefined}
      healthNotice={{
        requestId: healthAnswer?.ok === false ? healthAnswer.failure.requestId : undefined,
        description: canReadDiagnostics ? undefined : t('orchestratorUnreachable')
      }}
      diagnostics={
        <>
          {hosts && hosts.length > 1 ? <DockerHostsSection hosts={hosts} /> : null}
          {canReadDiagnostics ? (
            <DockerMetricsDashboard
              refreshKey={refreshKey}
              onRefreshComplete={completeMetricsRefresh}
              limits={<DockerOperationLimitsSection onSaved={refresh} />}
            />
          ) : null}
        </>
      }
    />
  )
}
