import 'server-only'
import { parseActionInput } from '@/server/actions/validated-action'
import { requireAdmin } from '@/server/auth/authorization'
import { platformResourceTarget } from '@/server/orchestrator/platform/action-input'
import { orchestratorPlatformClient } from '@/server/orchestrator/platform/client'
import {
  getPlatformContainerAction,
  getPlatformContainerLogsAction
} from '@/server/orchestrator/platform/container-actions'
import { loadDeviceEgressPolicy } from '@/server/orchestrator/platform/device-egress-policy'
import { getPlatformNetworkAction } from '@/server/orchestrator/platform/network-actions'
import { isLocalDockerHost } from '@/shared/model/platform/docker-host'
import { isWorkspaceResource } from '@/shared/model/platform/resource-machine'
import { readDockerHostName } from '../docker-host-name.server'
import type { DockerResourceRef, PlatformContainerDetails, PlatformNetworkDetails } from '@/shared/contracts/platform'
import type { ContainerResourceView } from '@/shared/model/container-resource-href'

/**
 * The details of each network the container is attached to, for the other containers on them. A network that cannot
 * be read only loses its member list in the diagram, so its failure stays out of the page.
 */
const loadAttachedNetworks = async (hostId: string, details: PlatformContainerDetails) => {
  const networks = await Promise.all(
    details.relatedNetworks.map(({ id }) =>
      getPlatformNetworkAction({ hostId, id }).catch((): PlatformNetworkDetails | null => null)
    )
  )
  return networks.filter(network => network !== null)
}

const loadContainerView = async (container: DockerResourceRef, view: ContainerResourceView) => {
  if (view === 'overview') {
    const details = await getPlatformContainerAction(container)
    const [networks, egress] = await Promise.all([
      loadAttachedNetworks(container.hostId, details),
      // The diagram leaves the policy out when it cannot be read; the rest of the page does not depend on it.
      isLocalDockerHost(container.hostId) && !isWorkspaceResource(details.container.labels)
        ? loadDeviceEgressPolicy(details.container.applicationId).catch(() => null)
        : null
    ])
    return { view, details, networks, egress }
  }
  if (view === 'inspect') return { view, details: await getPlatformContainerAction(container) }

  const { hostId, id } = parseActionInput(platformResourceTarget, container)
  await requireAdmin()
  const summary = await orchestratorPlatformClient.getPlatformContainerSummary(hostId, id)
  if (view === 'logs') {
    return { view, summary, pendingLogs: getPlatformContainerLogsAction({ hostId, id: summary.container.id }) }
  }
  return { view, summary }
}

export const loadRuntimeContainerDetailPageData = async (
  container: DockerResourceRef,
  view: ContainerResourceView = 'overview'
) => {
  const [data, hostName] = await Promise.all([loadContainerView(container, view), readDockerHostName(container.hostId)])
  return { ...data, hostId: container.hostId, hostName }
}
