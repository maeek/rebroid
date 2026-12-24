'use client'

import { useCallback, useState } from 'react'
import { useTranslations } from 'next-intl'
import { DockerMetricsDashboard } from '@/features/platform/metrics/docker-metrics-dashboard'
import { DockerOperationLimitsSection } from '@/features/platform/services/docker-operation-limits-section'
import { InfrastructureServiceLayout } from '@/features/platform/services/infrastructure-service-layout'
import { useRouterRefresh } from '@/hooks/use-router-refresh'
import { dockerRuntimeHealth } from '@/shared/model/diagnostics/service-health'
import { PlatformPageRefreshButton } from '@/shared/ui/actions/platform-page-refresh-button'
import { DockerHostsSection } from './docker-hosts-section'
import type { OrchestratorHealth } from '@/shared/contracts/diagnostics'
import type { DockerHost } from '@/shared/contracts/platform'

export const DockerOverviewPageClient = ({
  initialHealth,
  hosts = [],
  requestId
}: {
  initialHealth: OrchestratorHealth | null
  hosts?: DockerHost[]
  requestId?: string
}) => {
  const t = useTranslations('platformPages.docker')
  const [refreshKey, setRefreshKey] = useState(0)
  const { isRefreshing: refreshing, refresh: refreshPage } = useRouterRefresh()
  const [metricsRefresh, setMetricsRefresh] = useState({ pending: false, succeeded: true })
  const completeMetricsRefresh = useCallback((succeeded: boolean) => {
    setMetricsRefresh({ pending: false, succeeded })
  }, [])
  const canReadDiagnostics = initialHealth?.services.orchestrator.ok === true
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
          refreshResult={{ version: initialHealth, succeeded: canReadDiagnostics && metricsRefresh.succeeded }}
          isRefreshing={refreshing || (canReadDiagnostics && metricsRefresh.pending)}
          onRefresh={refresh}
        />
      }
      health={canReadDiagnostics ? dockerRuntimeHealth(initialHealth) : undefined}
      healthNotice={{
        requestId,
        description: canReadDiagnostics ? undefined : t('orchestratorUnreachable')
      }}
      diagnostics={
        <>
          {hosts.length > 1 ? <DockerHostsSection hosts={hosts} /> : null}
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
