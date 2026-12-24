'use server'

import { runBulk } from '@/server/actions/run-bulk'
import { runSafeAction } from '@/server/actions/safe-action'
import { parseActionInput } from '@/server/actions/validated-action'
import { requireAdmin } from '@/server/auth/authorization'
import { containersGridQuery, platformRemoveInput, platformResourceTarget } from './action-input'
import { orchestratorPlatformClient } from './client'
import { resolveContainerApplicationNames } from './container-application-names'
import { readPlatformContainerLogs } from './container-live-reads'
import { readDockerHosts } from './docker-hosts'
import { runAuditedDockerHostAction } from './platform-audit'
import { platformContainersGridResult } from './platform-grid-utils'
import type {
  DockerResourceRef,
  PlatformContainersGridResult,
  PlatformContainersGridQuery
} from '@/shared/contracts/platform'

export const listPlatformContainersGridAction = async (
  requestedQuery: PlatformContainersGridQuery = {}
): Promise<PlatformContainersGridResult> => {
  const query = parseActionInput(containersGridQuery, requestedQuery)
  await requireAdmin()
  const { rows, ...hosts } = await readDockerHosts(async (hostId, signal) =>
    resolveContainerApplicationNames(hostId, await orchestratorPlatformClient.listPlatformContainers(hostId, signal))
  )
  return { ...platformContainersGridResult(rows, query), ...hosts }
}

export const getPlatformContainerAction = async (container: DockerResourceRef) => {
  const { hostId, id } = parseActionInput(platformResourceTarget, container)
  await requireAdmin()
  const details = await orchestratorPlatformClient.getPlatformContainer(hostId, id)
  const [named] = await resolveContainerApplicationNames(hostId, [details.container])
  return { ...details, container: named ?? details.container }
}

export const getPlatformContainerLogsAction = async (
  container: DockerResourceRef,
  requestedTail: number = 500,
  requestedSinceSeconds: number | null = null
) =>
  runSafeAction(
    () =>
      readPlatformContainerLogs({
        ...container,
        tail: requestedTail,
        sinceSeconds: requestedSinceSeconds
      }),
    { fallbackMessage: 'Could not load container logs.', logLabel: 'getPlatformContainerLogsAction failed' }
  )

export const startPlatformContainerAction = async (container: DockerResourceRef) =>
  runSafeAction(
    () => {
      const { hostId, id } = parseActionInput(platformResourceTarget, container)
      return runAuditedDockerHostAction({
        action: 'docker.container.start',
        operation: () => orchestratorPlatformClient.startPlatformContainer(hostId, id),
        resourceType: 'docker_container',
        target: { hostId, id }
      })
    },
    { fallbackMessage: 'Could not start container.', logLabel: 'startPlatformContainerAction failed' }
  )

export const stopPlatformContainerAction = async (container: DockerResourceRef) =>
  runSafeAction(
    () => {
      const { hostId, id } = parseActionInput(platformResourceTarget, container)
      return runAuditedDockerHostAction({
        action: 'docker.container.stop',
        operation: () => orchestratorPlatformClient.stopPlatformContainer(hostId, id),
        resourceType: 'docker_container',
        target: { hostId, id }
      })
    },
    { fallbackMessage: 'Could not stop container.', logLabel: 'stopPlatformContainerAction failed' }
  )

export const removePlatformContainerAction = async (container: DockerResourceRef, requestedForce = false) =>
  runSafeAction(
    () => {
      const { hostId, id, force } = parseActionInput(platformRemoveInput, {
        ...container,
        force: requestedForce
      })
      return runAuditedDockerHostAction({
        action: 'docker.container.remove',
        details: { force },
        operation: () => orchestratorPlatformClient.removePlatformContainer(hostId, id, force),
        resourceType: 'docker_container',
        target: { hostId, id }
      })
    },
    { fallbackMessage: 'Could not remove container.', logLabel: 'removePlatformContainerAction failed' }
  )

export const startPlatformContainersAction = async (containers: DockerResourceRef[]) =>
  runBulk(containers, startPlatformContainerAction)

export const stopPlatformContainersAction = async (containers: DockerResourceRef[]) =>
  runBulk(containers, stopPlatformContainerAction)

export const removePlatformContainersAction = async (containers: DockerResourceRef[]) =>
  runBulk(containers, container => removePlatformContainerAction(container))
