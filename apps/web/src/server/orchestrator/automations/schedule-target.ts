import { machineTypeTargets } from '@rebroid/core/automation/machine-types'
import 'server-only'
import { workflowMachineType } from '@/shared/model/workflows/workflow-machine'
import {
  assertAutomationPermission,
  assertDefinitionPermissions,
  requireRunnableWorkflow,
  type requireAutomationUser
} from './action-helpers'
import { orchestratorAutomationsClient } from './client'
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
  if (target?.kind !== 'virtual-machine') {
    await requireRunnableWorkflow(user, automationId, { ...options, targetDeviceId: target?.id ?? '' }, { stored })
    return
  }
  // The orchestrator decides whether the account owns the machine and whether its feature is on.
  const workflow = await orchestratorAutomationsClient.get(user.ownerUserId, automationId)
  if (stored && machineTypeTargets[workflowMachineType(workflow)] !== target.kind) return
  if (!stored) assertAutomationPermission(user, 'virtual-machines:view')
  await assertDefinitionPermissions(user, workflow.definition, target.kind)
}
