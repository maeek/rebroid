import { containerFailure, containerFailures } from '@rebroid/core/automation/container-failures'
import { machineTypeTargets } from '@rebroid/core/automation/machine-types'
import { isLostVirtualMachine, machineUnavailable, scheduleSkipReason } from '@rebroid/core/automation/schedule-skips'
import 'server-only'
import { PublicActionError } from '@/server/errors/public-action-error'
import { workflowMachineType } from '@/shared/model/workflows/workflow-machine'
import { OrchestratorRequestError } from '../request'
import {
  assertAutomationPermission,
  assertDefinitionPermissions,
  requireRunnableWorkflow,
  type requireAutomationUser
} from './action-helpers'
import { orchestratorAutomationsClient } from './client'
import { assertMayUseKind } from './target-permissions'
import type { RunAutomationInput, SaveAutomationTriggerInput } from '@/shared/contracts/automation'
import type { WorkflowTargetRef } from '@rebroid/core/automation/targets'

type AutomationUser = Awaited<ReturnType<typeof requireAutomationUser>>

/** The machine a schedule request names. Undefined when it leaves the saved one. */
export const scheduleTarget = ({
  target,
  targetDeviceId
}: Pick<SaveAutomationTriggerInput, 'target' | 'targetDeviceId'>): WorkflowTargetRef | undefined =>
  target ?? (targetDeviceId === undefined ? undefined : { kind: 'device', id: targetDeviceId })

/**
 * Checks that the account may run the workflow on the machine. A schedule that already has both is `stored`: it can be
 * edited after its machine was removed or its workflow changed type, and its ticks are skipped until it can run again.
 */
export const requireSchedulableWorkflow = async (
  user: AutomationUser,
  automationId: string,
  target: WorkflowTargetRef | undefined,
  options: Pick<RunAutomationInput, 'profileMode' | 'profileName'>,
  stored = false
) => {
  if (!target || target.kind === 'device') {
    await requireRunnableWorkflow(user, automationId, { ...options, targetDeviceId: target?.id ?? '' }, { stored })
    return
  }
  if (!stored) {
    assertMayUseKind(user, target.kind)
    if (target.kind === 'virtual-machine') assertAutomationPermission(user, 'virtual-machines:view')
  }
  // The orchestrator decides whether the machine is there for the account and whether its feature is on.
  const workflow = await orchestratorAutomationsClient.get(user.ownerUserId, automationId)
  if (stored && machineTypeTargets[workflowMachineType(workflow)] !== target.kind) return
  await assertDefinitionPermissions(user, workflow.definition, target.kind)
}

const skipCode = ({ message, status }: Pick<OrchestratorRequestError, 'message' | 'status'>) => {
  if (message === machineUnavailable.hostAway || message === machineUnavailable.containerEngineAway)
    return 'upstream_unavailable'
  if (status === 404) return 'not_found'
  return status === 400 ? 'validation' : 'conflict'
}

/** Words a refused "Run now" as the list words a skipped tick. */
export const runNowError = (error: unknown) => {
  if (!(error instanceof OrchestratorRequestError)) return error
  const reason = scheduleSkipReason(error.message)
  if (!reason) return error
  return new PublicActionError(error.message, {
    code: skipCode(error),
    status: error.status,
    messageKey: 'automationTriggers.skipReason',
    messageValues: { reason }
  })
}

type ContainerRefusal = NonNullable<ReturnType<typeof containerFailure>>

const containerError = (failure: Pick<OrchestratorRequestError, 'message' | 'status'>, refusal: ContainerRefusal) =>
  new PublicActionError(failure.message, {
    code: skipCode(failure),
    status: failure.status,
    messageKey: 'sharedUi.runFailure.container',
    messageValues: refusal
  })

/** Says why the container of a run or schedule was refused, where the code alone says too little. */
export const containerRefusalError = (error: unknown) => {
  if (!(error instanceof OrchestratorRequestError)) return error
  const refusal = containerFailure(error.message)
  return refusal ? containerError(error, refusal) : error
}

/**
 * Words a refused machine. A virtual machine that is gone, that belongs to somebody else or whose host is unknown gets
 * one answer, so that it tells nothing about machines the account cannot see.
 */
export const machineRefusalError = (error: unknown) => {
  if (error instanceof OrchestratorRequestError && error.status === 404 && isLostVirtualMachine(error.message)) {
    return new PublicActionError('Virtual machine not found.', {
      code: 'not_found',
      status: 404,
      messageKey: 'automationTriggers.skipReason',
      messageValues: { reason: 'virtualMachineLost' }
    })
  }
  return containerRefusalError(error)
}

/** The name that somebody picked belongs to no container, or to another one by now. */
export const pickedContainerError = (reason: 'lost' | 'replaced') =>
  containerError({ message: containerFailures[reason], status: reason === 'lost' ? 404 : 409 }, { reason, value: 0 })
