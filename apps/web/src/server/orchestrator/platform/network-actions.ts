'use server'

import { runBulk } from '@/server/actions/run-bulk'
import { runSafeAction } from '@/server/actions/safe-action'
import { parseActionInput } from '@/server/actions/validated-action'
import { requireAdmin } from '@/server/auth/authorization'
import {
  networksGridQuery,
  platformNetworkDetachInput,
  platformResourceTarget,
  resourceOnHost,
  type PlatformResourceInput
} from './action-input'
import { orchestratorPlatformClient } from './client'
import { resolveContainerApplicationNames } from './container-application-names'
import { readDockerHosts } from './docker-hosts'
import { runAuditedDockerHostAction } from './platform-audit'
import { platformNetworksGridResult } from './platform-grid-utils'
import type { PlatformNetworksGridResult, PlatformNetworksGridQuery } from '@/shared/contracts/platform'

export const listPlatformNetworksGridAction = async (
  requestedQuery: PlatformNetworksGridQuery = {}
): Promise<PlatformNetworksGridResult> => {
  const query = parseActionInput(networksGridQuery, requestedQuery)
  await requireAdmin()
  const { rows, ...hosts } = await readDockerHosts(orchestratorPlatformClient.listPlatformNetworks)
  return { ...platformNetworksGridResult(rows, query), ...hosts }
}

export const getPlatformNetworkAction = async (network: PlatformResourceInput) => {
  const { hostId, id } = parseActionInput(platformResourceTarget, resourceOnHost(network))
  await requireAdmin()
  const details = await orchestratorPlatformClient.getPlatformNetwork(hostId, id)
  return { ...details, relatedContainers: await resolveContainerApplicationNames(hostId, details.relatedContainers) }
}

export const removePlatformNetworkAction = async (network: PlatformResourceInput) =>
  runSafeAction(
    () => {
      const { hostId, id } = parseActionInput(platformResourceTarget, resourceOnHost(network))
      return runAuditedDockerHostAction({
        action: 'docker.network.remove',
        operation: () => orchestratorPlatformClient.removePlatformNetwork(hostId, id),
        resourceType: 'docker_network',
        target: { hostId, id }
      })
    },
    { fallbackMessage: 'Could not remove network.', logLabel: 'removePlatformNetworkAction failed' }
  )

export const removePlatformNetworksAction = async (networks: PlatformResourceInput[]) =>
  runBulk(networks, removePlatformNetworkAction)

export const detachPlatformNetworkContainerAction = async (
  network: PlatformResourceInput,
  requestedContainerId: string
) =>
  runSafeAction(
    () => {
      const { hostId, id, containerId } = parseActionInput(platformNetworkDetachInput, {
        ...resourceOnHost(network),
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
