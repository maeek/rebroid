import { loadDeviceEgressPolicy } from '@/server/orchestrator/platform/device-egress-policy'
import { getPlatformNetworkAction } from '@/server/orchestrator/platform/network-actions'
import { streamed } from '@/server/streamed'
import { isLocalDockerHost } from '@/shared/model/platform/docker-host'
import { isWorkspaceResource } from '@/shared/model/platform/resource-machine'
import { readDockerHostName } from '../docker-host-name.server'
import type { DockerResourceRef, PlatformNetwork } from '@/shared/contracts/platform'

/**
 * The outbound policy of the device that a network belongs to, for its diagram, which leaves out what cannot be read.
 * The label of a network on another host names a device of the Rebroid there.
 */
const loadEgress = async (hostId: string, { labels }: PlatformNetwork) =>
  isLocalDockerHost(hostId) && !isWorkspaceResource(labels)
    ? loadDeviceEgressPolicy(labels['com.rebroid.application-id']).catch(() => null)
    : null

const loadNetwork = async (network: DockerResourceRef) => {
  const details = await getPlatformNetworkAction(network)
  return { details, egress: await streamed(loadEgress(network.hostId, details.network)) }
}

export const loadRuntimeNetworkDetailPageData = async (network: DockerResourceRef) => {
  const [data, hostName] = await Promise.all([loadNetwork(network), streamed(readDockerHostName(network.hostId))])
  return { ...data, hostName }
}
