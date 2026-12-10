'use server'

import { runSafeAction } from '@/server/actions/safe-action'
import { requireAdmin } from '@/server/auth/authorization'
import { readContainerLogTail, readContainerLogWindow } from '@/shared/model/platform/container-log-tail'
import { orchestratorPlatformClient } from './client'
import { resolveContainerApplicationNames } from './container-application-names'
import { runAuditedPlatformAction } from './platform-audit'
import { platformContainersGridResult } from './platform-grid-utils'
import type { PlatformContainersGridResult, PlatformContainersGridQuery } from '@/shared/contracts/platform'

export const listPlatformContainersGridAction = async (
  query: PlatformContainersGridQuery = {}
): Promise<PlatformContainersGridResult> => {
  await requireAdmin()
  const containers = await resolveContainerApplicationNames(await orchestratorPlatformClient.listPlatformContainers())
  return platformContainersGridResult(containers, query)
}

export const getPlatformContainerAction = async (id: string) => {
  await requireAdmin()
  const details = await orchestratorPlatformClient.getPlatformContainer(id)
  const [container] = await resolveContainerApplicationNames([details.container])
  return { ...details, container: container ?? details.container }
}

export const getPlatformContainerLogsAction = async (
  id: string,
  tail: number = 500,
  sinceSeconds: number | null = null
) =>
  runSafeAction(
    async () => {
      await requireAdmin()
      return orchestratorPlatformClient.getPlatformContainerLogs(
        id,
        readContainerLogTail(tail),
        readContainerLogWindow(sinceSeconds)
      )
    },
    { fallbackMessage: 'Could not load container logs.', logLabel: 'getPlatformContainerLogsAction failed' }
  )

export const getPlatformContainerStatsAction = async (id: string) => {
  await requireAdmin()
  return orchestratorPlatformClient.getPlatformContainerStats(id)
}

export const stopPlatformContainerAction = async (id: string) =>
  runSafeAction(
    () =>
      runAuditedPlatformAction({
        action: 'docker.container.stop',
        operation: () => orchestratorPlatformClient.stopPlatformContainer(id),
        resourceType: 'docker_container',
        resourceId: id
      }),
    { fallbackMessage: 'Could not stop container.', logLabel: 'stopPlatformContainerAction failed' }
  )

export const removePlatformContainerAction = async (id: string, force = false) =>
  runSafeAction(
    () =>
      runAuditedPlatformAction({
        action: 'docker.container.remove',
        details: { force },
        operation: () => orchestratorPlatformClient.removePlatformContainer(id, force),
        resourceType: 'docker_container',
        resourceId: id
      }),
    { fallbackMessage: 'Could not remove container.', logLabel: 'removePlatformContainerAction failed' }
  )
