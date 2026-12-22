'use server'

import { runBulk } from '@/server/actions/run-bulk'
import { runSafeAction } from '@/server/actions/safe-action'
import { parseActionInput } from '@/server/actions/validated-action'
import { requireAdmin } from '@/server/auth/authorization'
import { networksGridQuery, platformNetworkDetachInput, platformResourceTarget } from './action-input'
import { orchestratorPlatformClient } from './client'
import { resolveContainerApplicationNames } from './container-application-names'
import { runAuditedPlatformAction } from './platform-audit'
import { platformNetworksGridResult } from './platform-grid-utils'
import type { PlatformNetworksGridResult, PlatformNetworksGridQuery } from '@/shared/contracts/platform'

export const listPlatformNetworksGridAction = async (
  requestedQuery: PlatformNetworksGridQuery = {}
): Promise<PlatformNetworksGridResult> => {
  const query = parseActionInput(networksGridQuery, requestedQuery)
  await requireAdmin()
  return platformNetworksGridResult(await orchestratorPlatformClient.listPlatformNetworks(), query)
}

export const getPlatformNetworkAction = async (networkId: string) => {
  const { id } = parseActionInput(platformResourceTarget, { id: networkId })
  await requireAdmin()
  const details = await orchestratorPlatformClient.getPlatformNetwork(id)
  return { ...details, relatedContainers: await resolveContainerApplicationNames(details.relatedContainers) }
}

export const removePlatformNetworkAction = async (networkId: string) =>
  runSafeAction(
    () => {
      const { id } = parseActionInput(platformResourceTarget, { id: networkId })
      return runAuditedPlatformAction({
        action: 'docker.network.remove',
        operation: () => orchestratorPlatformClient.removePlatformNetwork(id),
        resourceType: 'docker_network',
        resourceId: id
      })
    },
    { fallbackMessage: 'Could not remove network.', logLabel: 'removePlatformNetworkAction failed' }
  )

export const removePlatformNetworksAction = async (networkIds: string[]) =>
  runBulk(networkIds, removePlatformNetworkAction)

export const detachPlatformNetworkContainerAction = async (networkId: string, containerId: string) =>
  runSafeAction(
    () => {
      const input = parseActionInput(platformNetworkDetachInput, { networkId, containerId })
      return runAuditedPlatformAction({
        action: 'docker.network.detach',
        details: { containerId: input.containerId },
        operation: () => orchestratorPlatformClient.detachPlatformNetworkContainer(input.networkId, input.containerId),
        resourceType: 'docker_network',
        resourceId: input.networkId
      })
    },
    { fallbackMessage: 'Could not detach the container.', logLabel: 'detachPlatformNetworkContainerAction failed' }
  )
