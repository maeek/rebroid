import type { ReactNode } from 'react'
import { notFound, unstable_rethrow } from 'next/navigation'
import { getTranslations } from 'next-intl/server'
import { loadFeatureFlags } from '@/server/orchestrator/features'
import { readOrchestratorPage } from '@/server/orchestrator/orchestrator-page-read'
import { readHostMetrics } from '@/server/orchestrator/platform/metric-reads'
import {
  readHostConsoleStates,
  readHosts,
  readNetworks,
  readStoragePools
} from '@/server/orchestrator/virtual-machines/reads'
import { isFeatureEffective } from '@/shared/model/features/feature-availability'
import { localDockerHostId } from '@/shared/model/platform/docker-host'
import { pagePath } from '@/shared/navigation/path'
import { PlatformRouteUnavailable } from '@/shared/ui/page/platform-route-unavailable'
import { isLocalHost } from './host-model'
import { HostPageFrame } from './host-page-frame'

/** A list the summary counts, or null when it could not be read: a failed read never fails the page. */
const settled = async <Value,>(read: () => Promise<Value>) => {
  try {
    return await read()
  } catch (error) {
    unstable_rethrow(error)
    return null
  }
}

/** The frame of a host's page: one read for every section, which shows itself at once. */
export const HostPageEntry = async ({ hostId, children }: { hostId: string; children: ReactNode }) => {
  // Started with the host reads, not after them; a failed read stays inside its own result.
  const inventoryRead = Promise.all([
    settled(() => readNetworks(hostId)),
    settled(() => readStoragePools(hostId))
  ]).then(([networks, pools]) => ({ networks, pools }))
  // An early return never awaits it; the page's own reads report the same failure.
  inventoryRead.catch(() => undefined)
  const result = await readOrchestratorPage(async () => {
    const [hosts, features] = await Promise.all([readHosts(), loadFeatureFlags()])
    const featureEnabled = isFeatureEffective(features, 'feature.virtual-machines')
    const shown = hosts.find(({ id }) => id === hostId)
    const ssh = featureEnabled && shown?.kind === 'ssh'
    const [consoles, metrics] = await Promise.all([
      ssh ? readHostConsoleStates() : undefined,
      shown && shown.kind !== 'ssh'
        ? settled(() => readHostMetrics({ hostId: isLocalHost(shown) ? localDockerHostId : shown.id }))
        : null
    ])
    return {
      hosts,
      consoles,
      metrics,
      featureEnabled,
      dockerEnabled: isFeatureEffective(features, 'feature.docker')
    }
  })
  if (!result.ok) {
    const t = await getTranslations('virtualMachines.hosts')
    return (
      <PlatformRouteUnavailable
        page='/admin/hosts/[hostId]'
        description={t('description')}
        requestId={result.failure.requestId}
        backAction={{ label: t('title'), href: pagePath('/admin/hosts') }}
      />
    )
  }
  if (!result.data.hosts.some(host => host.id === hostId)) notFound()
  const inventory = result.data.featureEnabled ? await inventoryRead : undefined
  return (
    <HostPageFrame
      hostId={hostId}
      initialHosts={result.data.hosts}
      initialConsoles={result.data.consoles}
      featureEnabled={result.data.featureEnabled}
      dockerEnabled={result.data.dockerEnabled}
      inventory={inventory}
      initialMetrics={result.data.metrics ?? undefined}
    >
      {children}
    </HostPageFrame>
  )
}
