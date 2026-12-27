import {
  requestApplicationStartAction,
  requestApplicationStopAction
} from '@/server/orchestrator/applications/actions/lifecycle/lifecycle-actions'
import {
  removePlatformContainerAction,
  stopPlatformContainerAction
} from '@/server/orchestrator/platform/container-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { waitForApplicationStop } from '@/shared/model/applications/wait-for-application-stop'
import type { ContainerPendingAction } from './container-detail-utils'
import type { DockerResourceRef } from '@/shared/contracts/platform'

/** Runs an action that a person confirmed for one container, from its page or the list. */
export const performContainerAction = async (
  action: ContainerPendingAction,
  { hostId, id, applicationId }: DockerResourceRef & { applicationId: string | null },
  { force = false }: { force?: boolean } = {}
) => {
  const target = { hostId, id }
  if (action === 'stop') {
    unwrapActionResult(await stopPlatformContainerAction(target))
    return
  }
  if (action === 'remove') {
    unwrapActionResult(await removePlatformContainerAction(target, force))
    return
  }
  if (!applicationId) throw new Error('Only device runtimes can be restarted here.')
  await waitForApplicationStop(
    applicationId,
    unwrapActionResult(await requestApplicationStopAction(applicationId, { restart: true }))
  )
  unwrapActionResult(await requestApplicationStartAction(applicationId))
}
