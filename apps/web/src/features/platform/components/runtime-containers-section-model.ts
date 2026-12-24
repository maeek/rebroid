import { isContainerRunning } from '@/shared/model/platform/container-state'
import { dockerRowId } from '@/shared/model/platform/docker-host'
import { pagePath } from '@/shared/navigation/path'
import { buildPlatformGridHref } from './runtime-grid-query-utils'
import type { OnDockerHost, PlatformContainer, PlatformContainersGridQuery } from '@/shared/contracts/platform'

type ContainersGridHrefInput = {
  gridQuery: PlatformContainersGridQuery
  patch: Partial<PlatformContainersGridQuery>
}

export type ContainerBulkActionType = 'start' | 'stop' | 'remove'

export const buildContainersGridHref = ({ gridQuery, patch }: ContainersGridHrefInput) =>
  buildPlatformGridHref({
    basePath: pagePath('/admin/docker/containers'),
    gridQuery,
    patch
  })

/** Docker starts only created or exited containers; device runtimes start from their device. */
export const canStartPlatformContainer = (container: { state: string; applicationId: string | null }) =>
  (container.state === 'created' || container.state === 'exited') && !container.applicationId

export const shouldStopContainerInBulkAction = (container: PlatformContainer) => isContainerRunning(container)

export const selectVisibleOrphanedContainerIds = (
  containers: OnDockerHost<PlatformContainer>[],
  selectedIds: Set<string>
) => {
  const next = new Set(selectedIds)
  for (const container of containers) {
    if (container.orphaned) {
      next.add(dockerRowId(container))
    }
  }
  return next
}
