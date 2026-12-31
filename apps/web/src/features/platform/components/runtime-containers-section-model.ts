import { isContainerRunning } from '@/shared/model/platform/container-state'
import { dockerRowId } from '@/shared/model/platform/docker-host'
import { containerChanges, isOrdinaryContainer } from '../details/runtime-container-detail/container-detail-utils'
import type { OnDockerHost, PlatformContainer } from '@/shared/contracts/platform'

export type ContainerBulkActionType = 'start' | 'stop' | 'restart' | 'update' | 'remove'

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
