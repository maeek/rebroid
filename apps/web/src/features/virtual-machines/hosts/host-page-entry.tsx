import type { ReactNode } from 'react'
import { notFound, unstable_rethrow } from 'next/navigation'
import { getTranslations } from 'next-intl/server'
import { readWorkspaceServers } from '@/server/orchestrator/container-workspaces/reads'
import { loadFeatureFlags } from '@/server/orchestrator/features'
import { readOrchestratorPage } from '@/server/orchestrator/orchestrator-page-read'
import { readHosts, readNetworks, readStoragePools } from '@/server/orchestrator/virtual-machines/reads'
import { streamed } from '@/server/streamed'
import { isFeatureEffective } from '@/shared/model/features/feature-availability'
import { dockerOnHosts } from '@/shared/model/features/host-features'
import { pagePath } from '@/shared/navigation/path'
import { PlatformRouteUnavailable } from '@/shared/ui/page/platform-route-unavailable'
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

/**
 * The frame of a host's page: one read for every section, which shows itself at once. Only the host itself decides
 * whether there is a page. Its networks and storage pools come into their cards.
 */
export const HostPageEntry = async ({ hostId, children }: { hostId: string; children: ReactNode }) => {
  const [result, features] = await Promise.all([readOrchestratorPage(readHosts), loadFeatureFlags()])
  if (!result.ok) {
    const t = await getTranslations('virtualMachines.hosts')
    return (
      <PlatformRouteUnavailable
        page='/admin/hosts/[hostId]'
        description={t('description')}
        failure={result.failure}
        backAction={{ label: t('title'), href: pagePath('/admin/hosts') }}
      />
    )
  }
  if (!result.data.some(host => host.id === hostId)) notFound()
  const featureEnabled = isFeatureEffective(features, 'feature.virtual-machines')
  const inventory = featureEnabled
    ? await streamed(
        Promise.all([settled(() => readNetworks(hostId)), settled(() => readStoragePools(hostId))]).then(
          ([networks, pools]) => ({ networks, pools })
        )
      )
    : undefined
  const containers = isFeatureEffective(features, 'feature.container-workspaces')
    ? await streamed(settled(readWorkspaceServers).then(servers => servers?.find(({ id }) => id === hostId) ?? null))
    : undefined
  return (
    <HostPageFrame
      hostId={hostId}
      initialHosts={result.data}
      featureEnabled={featureEnabled}
      {...dockerOnHosts(features?.features.find(({ key }) => key === 'feature.docker'))}
      remoteDesktopsEnabled={isFeatureEffective(features, 'feature.remote-desktops')}
      inventory={inventory}
      containers={containers}
    >
      {children}
    </HostPageFrame>
  )
}
