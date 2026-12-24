import { loadDeviceEgressPolicy } from '@/server/orchestrator/platform/device-egress-policy'
import { getPlatformNetworkAction } from '@/server/orchestrator/platform/network-actions'
import { isLocalDockerHost } from '@/shared/model/platform/docker-host'
import { isWorkspaceResource } from '@/shared/model/platform/resource-machine'
import { readDockerHostName } from '../docker-host-name.server'
import type { DockerResourceRef } from '@/shared/contracts/platform'

const loadNetwork = async (network: DockerResourceRef) => {
  const details = await getPlatformNetworkAction(network)
  // A device network's diagram shows the device's outbound policy, and leaves it out when it cannot be read. The label
  // of a network on another host names a device of the Rebroid there.
  const { labels } = details.network
  const egress =
    isLocalDockerHost(network.hostId) && !isWorkspaceResource(labels)
      ? await loadDeviceEgressPolicy(labels['com.rebroid.application-id']).catch(() => null)
      : null
  return { details, egress }
}

export const loadRuntimeNetworkDetailPageData = async (network: DockerResourceRef) => {
  const [data, hostName] = await Promise.all([loadNetwork(network), readDockerHostName(network.hostId)])
  return { ...data, hostName }
}
