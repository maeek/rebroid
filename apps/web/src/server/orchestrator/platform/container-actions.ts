'use server'

import { runBulk } from '@/server/actions/run-bulk'
import { runSafeAction } from '@/server/actions/safe-action'
import { parseActionInput } from '@/server/actions/validated-action'
import { requireAdmin } from '@/server/auth/authorization'
import { containersGridQuery, platformRemoveInput, platformResourceTarget } from './action-input'
import { orchestratorPlatformClient } from './client'
import { resolveContainerApplicationNames } from './container-application-names'
import { readPlatformContainerLogs } from './container-live-reads'
import { runAuditedPlatformAction } from './platform-audit'
import { platformContainersGridResult } from './platform-grid-utils'
import type { PlatformContainersGridResult, PlatformContainersGridQuery } from '@/shared/contracts/platform'

export const listPlatformContainersGridAction = async (
  requestedQuery: PlatformContainersGridQuery = {}
): Promise<PlatformContainersGridResult> => {
  const query = parseActionInput(containersGridQuery, requestedQuery)
  await requireAdmin()
  const containers = await resolveContainerApplicationNames(await orchestratorPlatformClient.listPlatformContainers())
  return platformContainersGridResult(containers, query)
}

export const getPlatformContainerAction = async (containerId: string) => {
  const { id } = parseActionInput(platformResourceTarget, { id: containerId })
  await requireAdmin()
  const details = await orchestratorPlatformClient.getPlatformContainer(id)
  const [container] = await resolveContainerApplicationNames([details.container])
  return { ...details, container: container ?? details.container }
}

export const getPlatformContainerLogsAction = async (
  containerId: string,
  requestedTail: number = 500,
  requestedSinceSeconds: number | null = null
) =>
  runSafeAction(
    () => readPlatformContainerLogs({ id: containerId, tail: requestedTail, sinceSeconds: requestedSinceSeconds }),
    { fallbackMessage: 'Could not load container logs.', logLabel: 'getPlatformContainerLogsAction failed' }
  )

export const startPlatformContainerAction = async (containerId: string) =>
  runSafeAction(
    () => {
      const { id } = parseActionInput(platformResourceTarget, { id: containerId })
      return runAuditedPlatformAction({
        action: 'docker.container.start',
        operation: () => orchestratorPlatformClient.startPlatformContainer(id),
        resourceType: 'docker_container',
        resourceId: id
      })
    },
    { fallbackMessage: 'Could not start container.', logLabel: 'startPlatformContainerAction failed' }
  )

export const stopPlatformContainerAction = async (containerId: string) =>
  runSafeAction(
    () => {
      const { id } = parseActionInput(platformResourceTarget, { id: containerId })
      return runAuditedPlatformAction({
        action: 'docker.container.stop',
        operation: () => orchestratorPlatformClient.stopPlatformContainer(id),
        resourceType: 'docker_container',
        resourceId: id
      })
    },
    { fallbackMessage: 'Could not stop container.', logLabel: 'stopPlatformContainerAction failed' }
  )

export const removePlatformContainerAction = async (containerId: string, requestedForce = false) =>
  runSafeAction(
    () => {
      const { id, force } = parseActionInput(platformRemoveInput, { id: containerId, force: requestedForce })
      return runAuditedPlatformAction({
        action: 'docker.container.remove',
        details: { force },
        operation: () => orchestratorPlatformClient.removePlatformContainer(id, force),
        resourceType: 'docker_container',
        resourceId: id
      })
    },
    { fallbackMessage: 'Could not remove container.', logLabel: 'removePlatformContainerAction failed' }
  )

export const startPlatformContainersAction = async (containerIds: string[]) =>
  runBulk(containerIds, startPlatformContainerAction)

export const stopPlatformContainersAction = async (containerIds: string[]) =>
  runBulk(containerIds, stopPlatformContainerAction)

export const removePlatformContainersAction = async (containerIds: string[]) =>
  runBulk(containerIds, id => removePlatformContainerAction(id))
