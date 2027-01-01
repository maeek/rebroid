'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { runBulk } from '@/server/actions/run-bulk'
import { serverAction } from '@/server/actions/server-action'
import { workflowTargetKey } from '@/shared/model/workflows/workflow-machine'
import { pagePath } from '@/shared/navigation/path'
import {
  assertAutomationPermission,
  recordAutomationAudit,
  requireAutomationUser,
  type ProfileChoice
} from './action-helpers'
import { automationId, createTriggerInput, updateTriggerInput } from './action-input'
import { orchestratorAutomationsClient } from './client'
import { machineRefusalError, runNowError } from './run-refusal'
import { scheduleTarget } from './schedule-target'
import { admitStart } from './start-admission'
import { targetAuditDetails } from './target-audit'
import { assertMayUseKind, targetKindOf } from './target-permissions'
import type { UpdateAutomationTriggerInput } from '@/shared/contracts/automation'
import type { WorkflowTargetRef } from '@rebroid/core/automation/targets'

const profileOf = ({ profileMode, profileName }: ProfileChoice): ProfileChoice => ({ profileMode, profileName })

const keyOf = (target: WorkflowTargetRef | null) => target && workflowTargetKey(target)

/** A schedule gives up its machine when it gets a workflow that runs without one. */
const needsMachine = async (ownerUserId: string, workflowId: string) =>
  targetKindOf((await orchestratorAutomationsClient.get(ownerUserId, workflowId)).definition) !== null

/** The form adds the revision it was opened with. */
const isPause = ({ enabled, inputRevision: _, ...rest }: UpdateAutomationTriggerInput) =>
  enabled === false && Object.keys(rest).length === 0

export const createAutomationTriggerAction = serverAction({
  access: () => requireAutomationUser('automations:manage'),
  input: createTriggerInput,
  failure: 'Could not create the trigger.',
  run: async (input, user) => {
    await admitStart(user, {
      workflowId: input.automationId,
      target: scheduleTarget(input) ?? null,
      device: profileOf(input),
      by: 'plan',
      trigger: 'schedule'
    })
    const trigger = await orchestratorAutomationsClient
      .createTrigger(user.ownerUserId, input)
      .catch((error: unknown) => {
        throw machineRefusalError(error)
      })
    revalidatePath(pagePath('/automations/schedules'))
    recordAutomationAudit(user.ownerUserId, 'automation.trigger.create', trigger.id, trigger.name, {
      automationId: trigger.automationId,
      targetDeviceId: trigger.targetDeviceId,
      ...(await targetAuditDetails(user, trigger.target))
    })
    return trigger
  }
})

export const updateAutomationTriggerAction = serverAction({
  access: () => requireAutomationUser('automations:manage'),
  input: z.strictObject({ id: automationId, input: updateTriggerInput }),
  failure: 'Could not update the trigger.',
  run: async ({ id, input }, user) => {
    const current = await orchestratorAutomationsClient.getTrigger(user.ownerUserId, id)
    const patch = Object.fromEntries(Object.entries(input).filter(([, value]) => value !== undefined))
    // Pausing runs nothing, so a schedule that can no longer run is paused like any other.
    if (!isPause(patch)) {
      // Also when it can no longer run, which skips the checks of its workflow below.
      const saved = current.target ?? null
      if (saved) assertMayUseKind(user, saved.kind)
      const effective = { ...current, ...patch }
      const isOtherWorkflow = effective.automationId !== current.automationId
      const target =
        scheduleTarget(input) ??
        (isOtherWorkflow && !(await needsMachine(user.ownerUserId, effective.automationId)) ? null : saved)
      const stored = !isOtherWorkflow && keyOf(target) === keyOf(saved)
      await admitStart(user, {
        workflowId: effective.automationId,
        target,
        device: profileOf(effective),
        by: 'plan',
        trigger: 'schedule',
        stored
      })
    }
    const trigger = await orchestratorAutomationsClient
      .updateTrigger(user.ownerUserId, id, patch)
      .catch((error: unknown) => {
        throw machineRefusalError(error)
      })
    revalidatePath(pagePath('/automations/schedules'))
    recordAutomationAudit(user.ownerUserId, 'automation.trigger.update', trigger.id, trigger.name, {
      fields: Object.keys(patch),
      ...(await targetAuditDetails(user, trigger.target))
    })
    return trigger
  }
})

export const deleteAutomationTriggerAction = serverAction({
  access: () => requireAutomationUser('automations:manage'),
  input: automationId,
  failure: 'Could not delete the trigger.',
  run: async (id, user) => {
    const trigger = await orchestratorAutomationsClient.removeTrigger(user.ownerUserId, id)
    revalidatePath(pagePath('/automations/schedules'))
    const details = await targetAuditDetails(user, trigger.target)
    recordAutomationAudit(user.ownerUserId, 'automation.trigger.delete', trigger.id, trigger.name, details)
    return trigger
  }
})

export const runAutomationTriggerAction = serverAction({
  access: () => requireAutomationUser('automations:run'),
  input: automationId,
  failure: 'Could not run the trigger.',
  run: async (id, user) => {
    const trigger = await orchestratorAutomationsClient.getTrigger(user.ownerUserId, id)
    const target = trigger.target ?? null
    if (target?.kind === 'device' && trigger.triggerConfig.startPolicy !== 'require-running')
      assertAutomationPermission(user, 'applications:start')
    await admitStart(user, {
      workflowId: trigger.automationId,
      target,
      device: profileOf(trigger),
      by: 'plan',
      trigger: 'schedule'
    })
    const run = await orchestratorAutomationsClient.runTrigger(user.ownerUserId, id).catch((error: unknown) => {
      throw runNowError(error)
    })
    revalidatePath(pagePath('/automations/schedules'))
    revalidatePath(pagePath('/automations/workflows'))
    revalidatePath(pagePath('/automations/workflows/[id]', { id: run.automationId }))
    recordAutomationAudit(user.ownerUserId, 'automation.trigger.run', id, id, {
      runId: run.id,
      targetDeviceId: run.targetDeviceId,
      ...(await targetAuditDetails(user, trigger.target, run.targetContainerId))
    })
    return run
  }
})

export const setAutomationTriggersEnabledAction = async (triggerIds: string[], enabled: boolean) =>
  runBulk(triggerIds, id => updateAutomationTriggerAction({ id, input: { enabled } }))

export const deleteAutomationTriggersAction = async (triggerIds: string[]) =>
  runBulk(triggerIds, deleteAutomationTriggerAction)

export const runAutomationTriggersAction = async (triggerIds: string[]) =>
  runBulk(triggerIds, runAutomationTriggerAction)
