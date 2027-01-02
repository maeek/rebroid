'use client'

import { useEffect, useMemo, useState } from 'react'
import { IconBroadcast, IconCast, IconServer, IconBrandDocker, IconDeviceDesktop } from '@tabler/icons-react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Notice } from '@/components/ui/notice'
import { SystemResources } from '@/features/platform/system/system-resources-page'
import { useRouterRefresh } from '@/hooks/use-router-refresh'
import { useStreamed } from '@/hooks/use-streamed'
import { dockerRuntimeHealth, serviceHealthState } from '@/shared/model/diagnostics/service-health'
import { useFeatureFlags } from '@/shared/model/features/feature-flags-context'
import { areHostPagesOn } from '@/shared/model/features/host-features'
import { useSeen } from '@/shared/model/seen-pages'
import { vmHostHealth, vmHostsUnavailable, type VmHostHealth } from '@/shared/model/virtual-machines/vm-host-health'
import { pagePath, withHash } from '@/shared/navigation/path'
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
import type { Streamed } from '@/shared/model/streamed'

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

/**
 * One row per virtual machine host, or one for the whole backend when its hosts could not be read. While the pages of the
 * hosts are off, a row leads to the switch of virtual machines.
 */
const virtualMachineRows = (contribution: unknown, hasHostPages: boolean, t: ServicesTranslator): ServiceRow[] => {
  const unavailable = vmHostsUnavailable(contribution)
  const feature = withHash(pagePath('/admin/system/features'), 'feature.virtual-machines')
  if (unavailable)
    return [
      {
        id: 'libvirt:all',
        title: t('libvirt.listTitle'),
        description: t('libvirt.listDescription'),
        Icon: IconDeviceDesktop,
        endpoint: null,
        timeoutMs: null,
        settingsSummary: t('libvirt.listTitle'),
        state: translatedHealthState(unavailable, t),
        href: hasHostPages ? pagePath('/admin/hosts') : feature
      }
    ]
  return vmHostHealth(contribution).map(host => ({
    id: `libvirt:${host.hostId}`,
    title: host.name,
    description: vmHostDescription(host, t),
    Icon: IconDeviceDesktop,
    endpoint: host.kind === 'local' ? t('libvirt.local') : t('libvirt.remote'),
    timeoutMs: null,
    settingsSummary: t('libvirt.listTitle'),
    state: translatedHealthState(host.health, t),
    href: hasHostPages ? pagePath('/admin/hosts/[hostId]', { hostId: host.hostId }) : feature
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
      Icon: IconBroadcast,
      endpoint: t('streamRelay.endpoint'),
      timeoutMs: null,
      settingsSummary: t('streamRelay.summary'),
      state: translatedHealthState(health, t),
      href: pagePath('/admin/system/logs')
    }
  ]
}

export type PlatformServicesData = {
  checkedAt?: string
  initialHealth: OrchestratorHealth | null
  initialSettings: OrchestratorUiSettings
  pendingContainers?: Promise<ServiceContainers | null>
  requestId?: string
}

export const PlatformServicesPage = ({
  source
}: {
  /** Without it the page still loads. */
  source?: Streamed<PlatformServicesData>
}) => {
  const { seen, remember, forget } = useSeen<PlatformServicesData>('services', '')
  const { data, current } = useStreamed(source, seen)
  useEffect(() => {
    if (!current) return
    if (data?.initialHealth?.services.orchestrator.ok) remember({ ...data, pendingContainers: undefined })
    else forget()
  }, [current, data, forget, remember])
  const { checkedAt, initialHealth = null, initialSettings, pendingContainers, requestId } = data ?? {}
  const loading = !data
  const t = useTranslations('platformServices')
  const router = useRouter()
  const { isRefreshing: refreshing, refresh } = useRouterRefresh()
  const unavailable = !loading && initialHealth?.services.orchestrator.ok !== true
  const [hasLoaded, setHasLoaded] = useState(!loading && !unavailable)
  if (!loading && !unavailable && !hasLoaded) setHasLoaded(true)
  const { getFeature, isFeatureEnabled } = useFeatureFlags()
  const hasHostPages = areHostPagesOn(isFeatureEnabled)
  const containerLinks = useServiceContainerLinks(pendingContainers)
  const { containers } = containerLinks

  const serviceRows = useMemo<ServiceRow[]>(() => {
    const services = initialSettings?.services
    const stateOf = (health: DisplayServiceHealth | undefined) =>
      loading ? undefined : translatedHealthState(health, t)
    const configurableRows: ServiceRow[] = visibleOptionalServiceIds(getFeature, initialHealth?.services).map(id => {
      const service = services?.[id]
      const meta = serviceMeta[id]
      return {
        id,
        title: t(`optional.${id}.title`),
        description: t(`optional.${id}.description`),
        Icon: meta.Icon,
        endpoint: service?.endpoint,
        containerId: containers?.[id]?.id,
        timeoutMs: service?.timeoutMs ?? null,
        settingsSummary: `${services ? serviceDetails(services, id, t) : ''} ${meta.featureKey}`,
        state: stateOf(initialHealth?.services[id]),
        href: pagePath(meta.page)
      }
    })

    const rows: ServiceRow[] = [
      {
        id: 'orchestrator',
        title: t('orchestrator.title'),
        description: t('orchestrator.description'),
        Icon: IconServer,
        endpoint: initialSettings?.orchestratorApiUrl,
        containerId: containers?.orchestrator?.id,
        timeoutMs: null,
        settingsSummary: t('orchestrator.summary'),
        state: stateOf(initialHealth?.services.orchestrator),
        href: pagePath('/admin/system/health/orchestrator')
      },
      {
        id: 'docker',
        title: t('docker.title'),
        description: t('docker.description'),
        Icon: IconBrandDocker,
        endpoint: t('docker.endpoint'),
        timeoutMs: null,
        settingsSummary: t('docker.summary'),
        state: stateOf(initialHealth ? dockerRuntimeHealth(initialHealth) : undefined),
        href: pagePath('/admin/docker')
      },
      ...configurableRows,
      ...virtualMachineRows(initialHealth?.services.libvirt, hasHostPages, t),
      {
        id: 'display',
        title: t('display.title'),
        description: t('display.description'),
        Icon: IconCast,
        endpoint: t('display.endpoint'),
        containerId: containers?.display?.id,
        timeoutMs: null,
        settingsSummary: t('display.summary'),
        state: stateOf(initialHealth?.services.display),
        href: pagePath('/admin/android/display')
      },
      ...streamRelayRows(initialHealth?.services, t)
    ]
    // The orchestrator does not check what is not in use here, and its page is closed.
    const unused = (['docker', 'display'] as const).filter(id => initialHealth?.services[id]?.status === 'disabled')
    return rows.filter(row => !unused.some(id => id === row.id))
  }, [getFeature, initialHealth, initialSettings, containers, loading, hasHostPages, t])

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
          isRefreshing={refreshing || !current}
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
      {!unavailable && (
        <ServiceContainerLinksStatus
          {...containerLinks}
          refreshing={refreshing}
          onRetry={refresh}
        />
      )}
      <SystemResources>
        <ServicesSection checkedAt={checkedAt}>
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
