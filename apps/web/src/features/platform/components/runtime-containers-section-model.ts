import { isContainerRunning } from '@/shared/model/platform/container-state'
import { dockerRowId } from '@/shared/model/platform/docker-host'
import { pagePath } from '@/shared/navigation/path'
import { containerChanges, isOrdinaryContainer } from '../details/runtime-container-detail/container-detail-utils'
import { buildPlatformGridHref } from './runtime-grid-query-utils'
import type { OnDockerHost, PlatformContainer, PlatformContainersGridQuery } from '@/shared/contracts/platform'

type ContainersGridHrefInput = {
  gridQuery: PlatformContainersGridQuery
  patch: Partial<PlatformContainersGridQuery>
}

export type ContainerBulkActionType = 'start' | 'stop' | 'restart' | 'update' | 'remove'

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

/** A device restarts through its own lifecycle, so a selection restarts only what Docker alone looks after. */
export const canRestartInBulkAction = (container: PlatformContainer) =>
  isContainerRunning(container) && isOrdinaryContainer(container)

/** A selection updates only what the last check found something newer for. */
export const canUpdateInBulkAction = (container: PlatformContainer) =>
  container.update === 'available' && containerChanges(container).update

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
