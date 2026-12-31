import {
  requestApplicationStartAction,
  requestApplicationStopAction
} from '@/server/orchestrator/applications/actions/lifecycle/lifecycle-actions'
import {
  killPlatformContainerAction,
  pausePlatformContainerAction,
  removePlatformContainerAction,
  restartPlatformContainerAction,
  startPlatformContainerAction,
  stopPlatformContainerAction,
  unpausePlatformContainerAction
} from '@/server/orchestrator/platform/container-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { waitForApplicationStop } from '@/shared/model/applications/wait-for-application-stop'
import type { ContainerInstantAction, ContainerPendingAction } from './container-detail-utils'
import type { ActionResult } from '@/shared/actions/action-result'
import type { DockerResourceRef } from '@/shared/contracts/platform'

const instantActions = {
  start: startPlatformContainerAction,
  pause: pausePlatformContainerAction,
  unpause: unpausePlatformContainerAction
} satisfies Record<ContainerInstantAction, unknown>

/** Runs an action that needs no confirmation, from the container's page or the list. */
export const performInstantContainerAction = async (
  action: ContainerInstantAction,
  { hostId, id }: DockerResourceRef
) => {
  const result: ActionResult<unknown> = await instantActions[action]({ hostId, id })
  unwrapActionResult(result)
}

const restartDevice = async (applicationId: string | null) => {
  if (!applicationId) throw new Error('Only a device can be restarted through its lifecycle.')
  await waitForApplicationStop(
    applicationId,
    unwrapActionResult(await requestApplicationStopAction(applicationId, { restart: true }))
  )
  unwrapActionResult(await requestApplicationStartAction(applicationId))
}

/** Runs an action that a person confirmed for one container, from its page or the list. */
export const performContainerAction = async (
  action: Exclude<ContainerPendingAction, 'update'>,
  { hostId, id, applicationId }: DockerResourceRef & { applicationId: string | null },
  { force = false }: { force?: boolean } = {}
) => {
  const target = { hostId, id }
  if (action === 'restartDevice') await restartDevice(applicationId)
  else if (action === 'remove') unwrapActionResult(await removePlatformContainerAction({ ...target, force }))
  else if (action === 'stop') unwrapActionResult(await stopPlatformContainerAction(target))
  else if (action === 'restart') unwrapActionResult(await restartPlatformContainerAction(target))
  else unwrapActionResult(await killPlatformContainerAction(target))
}
