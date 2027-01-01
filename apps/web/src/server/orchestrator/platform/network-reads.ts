import 'server-only'
import { z } from 'zod'
import { parseActionInput } from '@/server/actions/validated-action'
import { requireActingAdmin } from '@/server/auth/acting-admin'
import { exclusiveNetworkMode } from '@/shared/model/platform/container-network-mode'
import { dockerHostId } from './action-input'
import { orchestratorPlatformClient } from './client'
import { askDockerHost } from './docker-hosts'
import type { NetworkCandidateContainer, PlatformNetwork } from '@/shared/contracts/platform'

type ReadOptions = { response?: 'api'; signal?: AbortSignal }

const inspectedMode = z.object({ HostConfig: z.object({ NetworkMode: z.string() }) })

/** Reads the networks of one Docker host for an administrator, to connect a container to one of them. */
export const readHostNetworks = async (
  host: string,
  { response, signal }: ReadOptions = {}
): Promise<PlatformNetwork[]> => {
  const hostId = parseActionInput(dockerHostId, host)
  await requireActingAdmin(response)
  return askDockerHost(hostId, () => orchestratorPlatformClient.listPlatformNetworks(hostId, signal))
}

/**
 * Whether a container that is on no network can join one. The list looks the same for one that was detached from its
 * last network and one that uses the network of another container, so Docker is asked. Without an answer it stays.
 */
const canJoinNetworks = async (hostId: string, id: string) => {
  try {
    const { inspect } = await orchestratorPlatformClient.getPlatformContainer(hostId, id)
    const { data } = inspectedMode.safeParse(inspect)
    return exclusiveNetworkMode(data?.HostConfig.NetworkMode) === null
  } catch {
    return true
  }
}

/** Reads the containers of one Docker host that have networks of their own, for an administrator. */
export const readNetworkCandidateContainers = async (
  host: string,
  { response, signal }: ReadOptions = {}
): Promise<NetworkCandidateContainer[]> => {
  const hostId = parseActionInput(dockerHostId, host)
  await requireActingAdmin(response)
  const containers = await askDockerHost(hostId, () =>
    orchestratorPlatformClient.listPlatformContainers(hostId, signal)
  )
  const joinable = await Promise.all(
    containers.map(async ({ id, networks }) =>
      networks.length ? !networks.some(name => exclusiveNetworkMode(name)) : canJoinNetworks(hostId, id)
    )
  )
  return containers
    .filter((_, index) => joinable[index])
    .map(({ id, shortId, names, image, state, networks, managed, applicationId, ownService }) => ({
      id,
      shortId,
      names,
      image,
      state,
      networks,
      managed,
      applicationId,
      ownService
    }))
}
