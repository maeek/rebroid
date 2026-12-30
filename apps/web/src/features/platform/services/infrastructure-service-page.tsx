'use client'

import { useRouterRefresh } from '@/hooks/use-router-refresh'
import { useStreamed } from '@/hooks/use-streamed'
import { PlatformPageRefreshButton } from '@/shared/ui/actions/platform-page-refresh-button'
import { InfrastructureServiceLayout } from './infrastructure-service-layout'
import { ServiceContainerLinksStatus, useServiceContainerLinks } from './service-container-links-status'
import type { OrchestratorHealth, ServiceContainers } from '@/shared/contracts/diagnostics'
import type { Streamed } from '@/shared/model/streamed'

export type OrchestratorServiceData = {
  initialHealth: OrchestratorHealth | null
  pendingContainers?: Promise<ServiceContainers | null>
  requestId?: string
}

export const OrchestratorServicePage = ({
  apiUrl,
  source
}: {
  apiUrl?: string
  /** Without it the page still loads. */
  source?: Streamed<OrchestratorServiceData>
}) => {
  const { data, current } = useStreamed(source)
  const { initialHealth = null, pendingContainers, requestId } = data ?? {}
  const containerLinks = useServiceContainerLinks(pendingContainers)
  const { isRefreshing: refreshing, refresh } = useRouterRefresh()
  const health = initialHealth?.services.orchestrator
  const loading = !data
  return (
    <InfrastructureServiceLayout
      serviceId='orchestrator'
      loading={loading}
      apiUrl={apiUrl}
      container={containerLinks.containers?.orchestrator}
      containerLoading={loading || containerLinks.loading}
      notice={
        <ServiceContainerLinksStatus
          {...containerLinks}
          refreshing={refreshing}
          onRetry={refresh}
        />
      }
      actions={
        <PlatformPageRefreshButton
          refreshResult={{ version: initialHealth, succeeded: health?.ok === true }}
          isRefreshing={refreshing || !current}
          disabled={loading}
          onRefresh={refresh}
        />
      }
      health={health}
      healthNotice={{ requestId }}
    />
  )
}
