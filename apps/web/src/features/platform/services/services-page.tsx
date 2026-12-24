'use client'

import { useMemo, useState } from 'react'
import { IconBroadcast, IconCast, IconServer, IconBrandDocker, IconDeviceDesktop } from '@tabler/icons-react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Notice } from '@/components/ui/notice'
import { SystemResources } from '@/features/platform/system/system-resources-page'
import { useRouterRefresh } from '@/hooks/use-router-refresh'
import { dockerRuntimeHealth, serviceHealthState } from '@/shared/model/diagnostics/service-health'
import { useFeatureFlags } from '@/shared/model/features/feature-flags-context'
import { vmHostHealth, vmHostsUnavailable, type VmHostHealth } from '@/shared/model/virtual-machines/vm-host-health'
import { pagePath } from '@/shared/navigation/path'
import { PlatformPageRefreshButton } from '@/shared/ui/actions/platform-page-refresh-button'
import { PageLoadFailure } from '@/shared/ui/page/page-load-failure'
import { HostDiskNotice } from './host-disk-notice'
import { ServiceContainerLinksStatus, useServiceContainerLinks } from './service-container-links-status'
import { serviceDetails, serviceMeta, visibleOptionalServiceIds, type ServicesTranslator } from './service-definitions'
import { ServicesGrid } from './services-grid'
import { ServicesPageLayout, ServicesSection } from './services-page-layout'
import { streamRelayHealth } from './stream-relay-health'
import type { ServiceRow } from './service-row'
import type { OrchestratorHealth, ServiceContainers } from '@/shared/contracts/diagnostics'
import type { DisplayServiceHealth } from '@/shared/model/diagnostics/service-health'
import type { OrchestratorUiSettings } from '@/shared/model/settings/orchestrator-ui-settings'

/** The health badge in the active language; the service's own message is shown as received. */
const translatedHealthState = (
  health: DisplayServiceHealth | undefined,
  t: ServicesTranslator
): ServiceRow['state'] => {
  const state = serviceHealthState(health)
  if (!health) return { ...state, status: 'unknown', label: t('health.unknown'), description: t('health.unchecked') }
  return { ...state, status: health.status, label: t(`health.${health.status}`) }
}

/** The console channel of an SSH host, the only kind that reports one, or what the row is about. */
const vmHostDescription = (host: VmHostHealth, t: ServicesTranslator) => {
  if (host.consoleFailure) return t('libvirt.consoleRefused')
  if (host.sshSession === 'open') return t('libvirt.consoleOpen')
  if (host.sshSession === 'idle') return t('libvirt.consoleIdle')
  return t('libvirt.listDescription')
}

/** One row per virtual machine host, or one for the whole backend when its hosts could not be read. */
const virtualMachineRows = (contribution: unknown, t: ServicesTranslator): ServiceRow[] => {
  const unavailable = vmHostsUnavailable(contribution)
  if (unavailable)
    return [
      {
        id: 'libvirt:all',
        title: t('libvirt.listTitle'),
        description: t('libvirt.listDescription'),
        icon: <IconDeviceDesktop className='size-5' />,
        endpoint: null,
        timeoutMs: null,
        settingsSummary: t('libvirt.listTitle'),
        state: translatedHealthState(unavailable, t),
        href: pagePath('/admin/virtual-machines/hosts')
      }
    ]
  return vmHostHealth(contribution).map(host => ({
    id: `libvirt:${host.hostId}`,
    title: host.name,
    description: vmHostDescription(host, t),
    icon: <IconDeviceDesktop className='size-5' />,
    endpoint: host.kind === 'local' ? t('libvirt.local') : t('libvirt.remote'),
    timeoutMs: null,
    settingsSummary: t('libvirt.listTitle'),
    state: translatedHealthState(host.health, t),
    href: pagePath('/admin/virtual-machines/hosts/[hostId]', { hostId: host.hostId })
  }))
}

/** The stream relay, where this deployment has one. */
const streamRelayRows = (services: object | undefined, t: ServicesTranslator): ServiceRow[] => {
  const health = streamRelayHealth(services)
  if (!health) return []
  return [
    {
      id: 'stream-relay',
      title: t('streamRelay.title'),
      description: t('streamRelay.description'),
      icon: <IconBroadcast className='size-5' />,
      endpoint: t('streamRelay.endpoint'),
      timeoutMs: null,
      settingsSummary: t('streamRelay.summary'),
      state: translatedHealthState(health, t),
      href: pagePath('/admin/system/logs')
    }
  ]
}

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
  const t = useTranslations('platformServices')
  const router = useRouter()
  const { isRefreshing: refreshing, refresh } = useRouterRefresh()
  const unavailable = initialHealth?.services.orchestrator.ok !== true
  const [hasLoaded, setHasLoaded] = useState(!unavailable)
  if (!unavailable && !hasLoaded) setHasLoaded(true)
  const { getFeature } = useFeatureFlags()
  const containerLinks = useServiceContainerLinks(pendingContainers)
  const { containers } = containerLinks

  const serviceRows = useMemo<ServiceRow[]>(() => {
    const { services } = initialSettings
    const configurableRows: ServiceRow[] = visibleOptionalServiceIds(getFeature, initialHealth?.services).map(id => {
      const service = services[id]
      const meta = serviceMeta[id]
      return {
        id,
        title: t(`optional.${id}.title`),
        description: t(`optional.${id}.description`),
        icon: meta.icon,
        endpoint: service.endpoint,
        containerId: containers?.[id]?.id,
        timeoutMs: service.timeoutMs,
        settingsSummary: `${serviceDetails(services, id, t)} ${meta.featureKey}`,
        state: translatedHealthState(initialHealth?.services[id], t),
        href: pagePath(meta.page)
      }
    })

    const rows: ServiceRow[] = [
      {
        id: 'orchestrator',
        title: t('orchestrator.title'),
        description: t('orchestrator.description'),
        icon: <IconServer className='size-5' />,
        endpoint: initialSettings.orchestratorApiUrl,
        containerId: containers?.orchestrator?.id,
        timeoutMs: null,
        settingsSummary: t('orchestrator.summary'),
        state: translatedHealthState(initialHealth?.services.orchestrator, t),
        href: pagePath('/admin/system/health/orchestrator')
      },
      {
        id: 'docker',
        title: t('docker.title'),
        description: t('docker.description'),
        icon: <IconBrandDocker className='size-5' />,
        endpoint: t('docker.endpoint'),
        timeoutMs: null,
        settingsSummary: t('docker.summary'),
        state: translatedHealthState(initialHealth ? dockerRuntimeHealth(initialHealth) : undefined, t),
        href: pagePath('/admin/docker')
      },
      ...configurableRows,
      ...virtualMachineRows(initialHealth?.services.libvirt, t),
      {
        id: 'display',
        title: t('display.title'),
        description: t('display.description'),
        icon: <IconCast className='size-5' />,
        endpoint: t('display.endpoint'),
        containerId: containers?.display?.id,
        timeoutMs: null,
        settingsSummary: t('display.summary'),
        state: translatedHealthState(initialHealth?.services.display, t),
        href: pagePath('/admin/android/display')
      },
      ...streamRelayRows(initialHealth?.services, t)
    ]
    // The orchestrator does not check what is not in use here, and its page is closed.
    const unused = (['docker', 'display'] as const).filter(id => initialHealth?.services[id]?.status === 'disabled')
    return rows.filter(row => !unused.some(id => id === row.id))
  }, [getFeature, initialHealth, initialSettings, containers, t])

  if (unavailable && !hasLoaded)
    return (
      <ServicesPageLayout>
        <PageLoadFailure
          title={t('unavailable.title')}
          requestId={requestId}
          description={t('unavailable.description')}
          backAction={{ label: t('unavailable.back'), href: pagePath('/admin') }}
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
          title={t('stale.title')}
          description={t('stale.description')}
          requestId={requestId}
        />
      ) : null}
      <HostDiskNotice services={initialHealth?.services} />
      <SystemResources>
        <ServicesSection checkedAt={checkedAt}>
          {!unavailable && (
            <ServiceContainerLinksStatus
              {...containerLinks}
              refreshing={refreshing}
              onRetry={refresh}
            />
          )}
          <ServicesGrid
            disabled={unavailable}
            rows={serviceRows}
            onActivate={service => router.push(service.href)}
          />
        </ServicesSection>
      </SystemResources>
    </ServicesPageLayout>
  )
}
