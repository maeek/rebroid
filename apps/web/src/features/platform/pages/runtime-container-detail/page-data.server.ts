import 'server-only'
import { getCurrentUser } from '@/server/auth/authorization'
import { getPlatformContainerAction } from '@/server/orchestrator/platform/container-actions'
import { loadDeviceEgressPolicy } from '@/server/orchestrator/platform/device-egress-policy'
import { getPlatformNetworkAction } from '@/server/orchestrator/platform/network-actions'
import { streamed } from '@/server/streamed'
import { isLocalDockerHost } from '@/shared/model/platform/docker-host'
import { isWorkspaceResource } from '@/shared/model/platform/resource-machine'
import { dockerOpenTerminal, hasDockerTerminalPrivilege } from '@/shared/permissions/docker-terminal'
import { readDockerHostName } from '../docker-host-name.server'
import type { DockerResourceRef, PlatformContainerDetails, PlatformNetworkDetails } from '@/shared/contracts/platform'

/** Only containers of Rebroid's own host have a terminal, and only for an account with the right to open one. */
export const canOpenContainerTerminal = async (hostId: string) =>
  isLocalDockerHost(hostId) && hasDockerTerminalPrivilege(await getCurrentUser(), dockerOpenTerminal)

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

const loadContainer = async (container: DockerResourceRef) => {
  const details = await getPlatformContainerAction(container)
  const [networks, egress] = await Promise.all([
    streamed(loadAttachedNetworks(container.hostId, details)),
    // The diagram leaves the policy out when it cannot be read; the rest of the page does not depend on it.
    streamed(
      isLocalDockerHost(container.hostId) && !isWorkspaceResource(details.container.labels)
        ? loadDeviceEgressPolicy(details.container.applicationId).catch(() => null)
        : Promise.resolve(null)
    )
  ])
  return { details, networks, egress }
}

/** What every section of a container's page shows. Only its own details hold the page back. Logs, processes and usage are read by their sections. */
export const loadRuntimeContainerDetailPageData = async (container: DockerResourceRef) => {
  const [data, hostName, canOpenTerminal] = await Promise.all([
    loadContainer(container),
    streamed(readDockerHostName(container.hostId)),
    canOpenContainerTerminal(container.hostId)
  ])
  return { ...data, hostId: container.hostId, hostName, canOpenTerminal }
}
