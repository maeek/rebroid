'use client'

import { useMemo, useState, useTransition } from 'react'
import { IconCast, IconServer, IconBrandDocker } from '@tabler/icons-react'
import { useRouter } from 'next/navigation'
import { Notice } from '@/components/ui/notice'
import { dockerRuntimeHealth, serviceHealthState } from '@/shared/model/diagnostics/service-health'
import { useFeatureFlags } from '@/shared/model/features/feature-flags-context'
import { PlatformPageRefreshButton } from '@/shared/ui/actions/platform-page-refresh-button'
import { DateTimeValue } from '@/shared/ui/date-time-value'
import { PageLoadFailure } from '@/shared/ui/page/page-load-failure'
import { ServiceContainerLinksStatus, useServiceContainerLinks } from './service-container-links-status'
import { serviceDetails, serviceMeta, visibleOptionalServiceIds } from './service-definitions'
import { ServicesGrid } from './services-grid'
import { ServicesPageLayout } from './services-page-layout'
import type { ServiceRow } from './service-row'
import type { OrchestratorHealth, ServiceContainers } from '@/shared/contracts/diagnostics'
import type { OrchestratorUiSettings } from '@/shared/model/settings/orchestrator-ui-settings'

export const PlatformServicesPage = ({
  initialHealth,
  checkedAt,
  initialSettings,
  pendingContainers,
  requestId
}: {
  checkedAt?: string
  initialHealth: OrchestratorHealth | null
  initialSettings: OrchestratorUiSettings
  pendingContainers?: Promise<ServiceContainers | null>
  requestId?: string
}) => {
  const router = useRouter()
  const [refreshing, startRefresh] = useTransition()
  const unavailable = initialHealth?.services.orchestrator.ok !== true
  const [hasLoaded, setHasLoaded] = useState(!unavailable)
  if (!unavailable && !hasLoaded) setHasLoaded(true)
  const { getFeature } = useFeatureFlags()
  const containerLinks = useServiceContainerLinks(pendingContainers)
  const { containers } = containerLinks
  const refresh = () => startRefresh(() => router.refresh())

  const serviceRows = useMemo<ServiceRow[]>(() => {
    const { services } = initialSettings
    const configurableRows: ServiceRow[] = visibleOptionalServiceIds(getFeature, initialHealth?.services).map(id => {
      const service = services[id]
      const meta = serviceMeta[id]
      return {
        id,
        title: meta.title,
        description: meta.description,
        icon: meta.icon,
        endpoint: service.endpoint,
        containerId: containers?.[id]?.id,
        timeoutMs: service.timeoutMs,
        settingsSummary: `${serviceDetails(services, id)} ${meta.featureKey}`,
        state: serviceHealthState(initialHealth?.services[id]),
        href: meta.href
      }
    })

    return [
      {
        id: 'orchestrator',
        title: 'Orchestrator',
        description: 'Application lifecycle and platform API.',
        icon: <IconServer className='size-5' />,
        endpoint: initialSettings.orchestratorApiUrl,
        containerId: containers?.orchestrator?.id,
        timeoutMs: null,
        settingsSummary: 'Platform API',
        state: serviceHealthState(initialHealth?.services.orchestrator),
        href: '/platform/services?service=orchestrator'
      },
      {
        id: 'docker',
        title: 'Docker',
        description: 'Container engine, runtime, and operation diagnostics.',
        icon: <IconBrandDocker className='size-5' />,
        endpoint: 'Managed by deployment',
        timeoutMs: null,
        settingsSummary: 'Infrastructure diagnostics and operation limits',
        state: serviceHealthState(initialHealth ? dockerRuntimeHealth(initialHealth) : undefined),
        href: '/runtime/docker'
      },
      ...configurableRows,
      {
        id: 'display',
        title: 'Display service',
        description: 'Live streaming and viewer sessions.',
        icon: <IconCast className='size-5' />,
        endpoint: 'Managed internally',
        containerId: containers?.display?.id,
        timeoutMs: null,
        settingsSummary: 'Viewer session management',
        state: serviceHealthState(initialHealth?.services.display),
        href: '/platform/casting'
      }
    ]
  }, [getFeature, initialHealth, initialSettings, containers])

  if (unavailable && !hasLoaded)
    return (
      <ServicesPageLayout>
        <PageLoadFailure
          title='Services unavailable'
          requestId={requestId}
          description='Service connections and health could not be loaded from the orchestrator.'
          backAction={{ label: 'Go to overview', href: '/platform' }}
        />
      </ServicesPageLayout>
    )

  return (
    <ServicesPageLayout
      breadcrumbRefresh={
        <PlatformPageRefreshButton
          refreshResult={{ version: initialHealth, succeeded: !unavailable }}
          isRefreshing={refreshing}
          onRefresh={refresh}
        />
      }
    >
      {unavailable ? (
        <Notice
          tone='warning'
          title='Services could not be refreshed'
          description='Refresh to reconnect and load service health.'
        >
          {requestId ? <p className='text-xs text-foreground-muted'>Reference: {requestId}</p> : null}
        </Notice>
      ) : null}
      {checkedAt && (
        <p className='text-xs text-foreground-muted'>
          Last checked{' '}
          <DateTimeValue
            value={checkedAt}
            compact
          />
        </p>
      )}
      <ServiceContainerLinksStatus
        {...containerLinks}
        refreshing={refreshing}
        onRetry={refresh}
      />
      <ServicesGrid
        disabled={unavailable}
        rows={serviceRows}
        onActivate={service => router.push(service.href)}
      />
    </ServicesPageLayout>
  )
}
