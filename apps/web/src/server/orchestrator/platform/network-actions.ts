'use server'

import { runBulk } from '@/server/actions/run-bulk'
import { parseActionInput } from '@/server/actions/validated-action'
import { requireActingAdmin } from '@/server/auth/acting-admin'
import { platformNetworkConnectInput, platformNetworkDetachInput, platformResourceTarget } from './action-input'
import { orchestratorPlatformClient as client } from './client'
import { resolveContainerApplicationNames } from './container-application-names'
import { dockerHostAction } from './platform-audit'
import type { DockerResourceRef } from '@/shared/contracts/platform'

export const getPlatformNetworkAction = async (network: DockerResourceRef) => {
  const { hostId, id } = parseActionInput(platformResourceTarget, network)
  await requireActingAdmin()
  const details = await client.getPlatformNetwork(hostId, id)
  return { ...details, relatedContainers: await resolveContainerApplicationNames(hostId, details.relatedContainers) }
}

export const removePlatformNetworkAction = dockerHostAction({
  input: platformResourceTarget,
  failure: 'Could not remove network.',
  action: 'docker.network.remove',
  resourceType: 'docker_network',
  operation: ({ hostId, id }) => client.removePlatformNetwork(hostId, id)
})

export const removePlatformNetworksAction = async (networks: DockerResourceRef[]) =>
  runBulk(networks, removePlatformNetworkAction)

export const detachPlatformNetworkContainerAction = dockerHostAction({
  input: platformNetworkDetachInput,
  failure: 'Could not detach the container.',
  action: 'docker.network.detach',
  resourceType: 'docker_network',
  details: ({ containerId }) => ({ containerId }),
  operation: ({ hostId, id, containerId }) => client.detachPlatformNetworkContainer(hostId, id, containerId)
})

export const connectPlatformNetworkContainerAction = dockerHostAction({
  input: platformNetworkConnectInput,
  failure: 'Could not connect the container.',
  action: 'docker.network.connect',
  resourceType: 'docker_network',
  details: ({ hostId: _host, id: _id, ...input }) => input,
  operation: ({ hostId, id, ...input }) => client.connectPlatformNetworkContainer(hostId, id, input)
})
