'use server'

import { runBulk } from '@/server/actions/run-bulk'
import { runSafeAction } from '@/server/actions/safe-action'
import { parseActionInput } from '@/server/actions/validated-action'
import { requireAdmin } from '@/server/auth/authorization'
import {
  networksGridQuery,
  platformNetworkConnectInput,
  platformNetworkDetachInput,
  platformResourceTarget
} from './action-input'
import { orchestratorPlatformClient } from './client'
import { resolveContainerApplicationNames } from './container-application-names'
import { readDockerHosts } from './docker-hosts'
import { runAuditedDockerHostAction } from './platform-audit'
import { platformNetworksGridResult } from './platform-grid-utils'
import type {
  DockerResourceRef,
  PlatformNetworksGridResult,
  PlatformNetworksGridQuery
} from '@/shared/contracts/platform'
import type { ConnectNetworkContainer } from '@rebroid/core/contracts/docker'

export const listPlatformNetworksGridAction = async (
  requestedQuery: PlatformNetworksGridQuery = {}
): Promise<PlatformNetworksGridResult> => {
  const query = parseActionInput(networksGridQuery, requestedQuery)
  await requireAdmin()
  const { rows, ...hosts } = await readDockerHosts(orchestratorPlatformClient.listPlatformNetworks)
  return { ...platformNetworksGridResult(rows, query), ...hosts }
}

export const getPlatformNetworkAction = async (network: DockerResourceRef) => {
  const { hostId, id } = parseActionInput(platformResourceTarget, network)
  await requireAdmin()
  const details = await orchestratorPlatformClient.getPlatformNetwork(hostId, id)
  return { ...details, relatedContainers: await resolveContainerApplicationNames(hostId, details.relatedContainers) }
}

export const removePlatformNetworkAction = async (network: DockerResourceRef) =>
  runSafeAction(
    () => {
      const { hostId, id } = parseActionInput(platformResourceTarget, network)
      return runAuditedDockerHostAction({
        action: 'docker.network.remove',
        operation: () => orchestratorPlatformClient.removePlatformNetwork(hostId, id),
        resourceType: 'docker_network',
        target: { hostId, id }
      })
    },
    { fallbackMessage: 'Could not remove network.', logLabel: 'removePlatformNetworkAction failed' }
  )

export const removePlatformNetworksAction = async (networks: DockerResourceRef[]) =>
  runBulk(networks, removePlatformNetworkAction)

export const detachPlatformNetworkContainerAction = async (network: DockerResourceRef, requestedContainerId: string) =>
  runSafeAction(
    () => {
      const { hostId, id, containerId } = parseActionInput(platformNetworkDetachInput, {
        ...network,
        containerId: requestedContainerId
      })
      return runAuditedDockerHostAction({
        action: 'docker.network.detach',
        details: { containerId },
        operation: () => orchestratorPlatformClient.detachPlatformNetworkContainer(hostId, id, containerId),
        resourceType: 'docker_network',
        target: { hostId, id }
      })
    },
    { fallbackMessage: 'Could not detach the container.', logLabel: 'detachPlatformNetworkContainerAction failed' }
  )

export const connectPlatformNetworkContainerAction = async (
  network: DockerResourceRef,
  requested: ConnectNetworkContainer
) =>
  runSafeAction(
    () => {
      const { hostId, id, ...input } = parseActionInput(platformNetworkConnectInput, { ...requested, ...network })
      return runAuditedDockerHostAction({
        action: 'docker.network.connect',
        details: input,
        operation: () => orchestratorPlatformClient.connectPlatformNetworkContainer(hostId, id, input),
        resourceType: 'docker_network',
        target: { hostId, id }
      })
    },
    { fallbackMessage: 'Could not connect the container.', logLabel: 'connectPlatformNetworkContainerAction failed' }
  )
