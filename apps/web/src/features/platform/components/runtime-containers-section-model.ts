import { summarizeBulkResults } from '@/shared/actions/bulk-action-results'
import { buildPlatformGridHref } from './runtime-grid-query-utils'
import type { ActionResult } from '@/shared/actions/action-result'
import type { PlatformContainer, PlatformContainersGridQuery } from '@/shared/contracts/platform'

type ContainersGridHrefInput = {
  gridQuery: PlatformContainersGridQuery
  patch: Partial<PlatformContainersGridQuery>
}

export type ContainerBulkActionType = 'start' | 'stop' | 'remove'

export const buildContainersGridHref = ({ gridQuery, patch }: ContainersGridHrefInput) =>
  buildPlatformGridHref({
    basePath: '/runtime/containers',
    gridQuery,
    patch
  })

export const canRunBulkContainerAction = (containers: PlatformContainer[]) => containers.length > 0

/** Docker starts only created or exited containers; device runtimes start from their device. */
export const canStartPlatformContainer = (container: { state: string; applicationId: string | null }) =>
  (container.state === 'created' || container.state === 'exited') && !container.applicationId

export const shouldStopContainerInBulkAction = (container: PlatformContainer) => container.state === 'running'

export const selectVisibleOrphanedContainerIds = (containers: PlatformContainer[], selectedIds: Set<string>) => {
  const next = new Set(selectedIds)
  for (const container of containers) {
    if (container.orphaned) {
      next.add(container.id)
    }
  }
  return next
}

const bulkSummaryCopy: Record<ContainerBulkActionType, { success: string; failure: string }> = {
  start: { success: 'Selected containers started', failure: 'Some containers could not be started' },
  stop: { success: 'Selected containers stopped', failure: 'Some containers could not be stopped' },
  remove: { success: 'Selected containers removed', failure: 'Some containers could not be removed' }
}

export const summarizeContainerBulkActionResults = (
  results: Array<PromiseSettledResult<unknown> | ActionResult<unknown>>,
  type: ContainerBulkActionType
) => summarizeBulkResults(results, bulkSummaryCopy[type].success, bulkSummaryCopy[type].failure)
