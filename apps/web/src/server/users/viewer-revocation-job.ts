import { randomUUID } from 'node:crypto'
import 'server-only'
import { runWebMaintenance } from '@/server/maintenance/web-maintenance'
import { logger } from '@/server/observability/logger'
import type { ViewerRevocationJob } from '@/server/persistence/web-maintenance-repository'

/** `deletedUserIds` are the accounts among `userIds` that no longer exist: the job also clears what they own. */
export const createViewerRevocationJob = (
  userIds: readonly string[],
  requestId: string = randomUUID(),
  deletedUserIds: readonly string[] = []
): ViewerRevocationJob => ({
  id: randomUUID(),
  requestId,
  kind: 'viewer-revocation',
  userIds,
  deletedUserIds
})

export const finishViewerRevocation = async (job: ViewerRevocationJob) => {
  const complete = await runWebMaintenance(job.id)
  if (!complete) logger.warn('viewer.revocation_pending', { requestId: job.requestId, jobId: job.id })
  return complete
}
