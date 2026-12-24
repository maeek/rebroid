import 'server-only'
import { requireAdmin } from '@/server/auth/authorization'
import { orchestratorPlatformClient } from '@/server/orchestrator/platform/client'
import {
  getPlatformContainerAction,
  getPlatformContainerLogsAction
} from '@/server/orchestrator/platform/container-actions'
import { loadDeviceEgressPolicy } from '@/server/orchestrator/platform/device-egress-policy'
import { getPlatformNetworkAction } from '@/server/orchestrator/platform/network-actions'
import { localDockerHostId } from '@/shared/model/platform/docker-host'
import type { PlatformContainerDetails, PlatformNetworkDetails } from '@/shared/contracts/platform'
import type { ContainerResourceView } from '@/shared/model/container-resource-href'

/**
 * The details of each network the container is attached to, for the other containers on them. A network that cannot
 * be read only loses its member list in the diagram, so its failure stays out of the page.
 */
const loadAttachedNetworks = async (details: PlatformContainerDetails) => {
  const networks = await Promise.all(
    details.relatedNetworks.map(network =>
      getPlatformNetworkAction(network.id).catch((): PlatformNetworkDetails | null => null)
    )
  )
  return networks.filter(network => network !== null)
}

export const loadRuntimeContainerDetailPageData = async (id: string, view: ContainerResourceView = 'overview') => {
  if (view === 'overview') {
    const details = await getPlatformContainerAction(id)
    const [networks, egress] = await Promise.all([
      loadAttachedNetworks(details),
      // The diagram leaves the policy out when it cannot be read; the rest of the page does not depend on it.
      loadDeviceEgressPolicy(details.container.applicationId).catch(() => null)
    ])
    return { view, details, networks, egress }
  }
  if (view === 'inspect') return { view, details: await getPlatformContainerAction(id) }

  await requireAdmin()
  const summary = await orchestratorPlatformClient.getPlatformContainerSummary(localDockerHostId, id)
  if (view === 'logs') return { view, summary, pendingLogs: getPlatformContainerLogsAction(summary.container.id) }
  return { view, summary }
}
