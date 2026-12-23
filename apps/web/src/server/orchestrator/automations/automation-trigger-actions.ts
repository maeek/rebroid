'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { runBulk } from '@/server/actions/run-bulk'
import { runSafeAction } from '@/server/actions/safe-action'
import { parseActionInput } from '@/server/actions/validated-action'
import { workflowTargetKey } from '@/shared/model/workflows/workflow-machine'
import { pagePath } from '@/shared/navigation/path'
import { assertAutomationPermission, recordAutomationAudit, requireAutomationUser } from './action-helpers'
import { automationId, createTriggerInput, updateTriggerInput } from './action-input'
import { orchestratorAutomationsClient } from './client'
import { requireSchedulableWorkflow, runNowError, scheduleTarget } from './schedule-target'
import { virtualMachineAuditDetails } from './target-audit'
import type { SaveAutomationTriggerInput } from '@/shared/contracts/automation'

const triggerTarget = z.object({ id: automationId })

/** The form adds the revision it was opened with. */
const isPause = ({ enabled, inputRevision: _, ...rest }: Partial<SaveAutomationTriggerInput>) =>
  enabled === false && Object.keys(rest).length === 0

export const createAutomationTriggerAction = async (request: SaveAutomationTriggerInput) =>
  runSafeAction(
    async () => {
      const input = parseActionInput(createTriggerInput, request)
      const user = await requireAutomationUser('automations:manage')
      await requireSchedulableWorkflow(user, input.automationId, scheduleTarget(input), input)
      const trigger = await orchestratorAutomationsClient.createTrigger(user.ownerUserId, input)
      revalidatePath(pagePath('/automations/schedules'))
      recordAutomationAudit(user.ownerUserId, 'automation.trigger.create', trigger.id, trigger.name, {
        automationId: trigger.automationId,
        targetDeviceId: trigger.targetDeviceId,
        ...(await virtualMachineAuditDetails(user, trigger.target))
      })
      return trigger
    },
    { fallbackMessage: 'Could not create the trigger.', logLabel: 'createAutomationTriggerAction' }
  )

export const updateAutomationTriggerAction = async (triggerId: string, request: Partial<SaveAutomationTriggerInput>) =>
  runSafeAction(
    async () => {
      const { id } = parseActionInput(triggerTarget, { id: triggerId })
      const input = parseActionInput(updateTriggerInput, request)
      const user = await requireAutomationUser('automations:manage')
      const current = await orchestratorAutomationsClient.getTrigger(user.ownerUserId, id)
      const patch = Object.fromEntries(Object.entries(input).filter(([, value]) => value !== undefined))
      // Pausing runs nothing, so a schedule that can no longer run is paused like any other.
      if (!isPause(patch)) {
        const effective = { ...current, ...patch }
        const target = scheduleTarget(input) ?? current.target
        const stored =
          effective.automationId === current.automationId &&
          workflowTargetKey(target) === workflowTargetKey(current.target)
        await requireSchedulableWorkflow(user, effective.automationId, target, effective, stored)
      }
      const trigger = await orchestratorAutomationsClient.updateTrigger(user.ownerUserId, id, patch)
      revalidatePath(pagePath('/automations/schedules'))
      recordAutomationAudit(user.ownerUserId, 'automation.trigger.update', trigger.id, trigger.name, {
        fields: Object.keys(patch),
        ...(await virtualMachineAuditDetails(user, trigger.target))
      })
      return trigger
    },
    { fallbackMessage: 'Could not update the trigger.', logLabel: 'updateAutomationTriggerAction' }
  )

export const deleteAutomationTriggerAction = async (triggerId: string) =>
  runSafeAction(
    async () => {
      const { id } = parseActionInput(triggerTarget, { id: triggerId })
      const user = await requireAutomationUser('automations:manage')
      const trigger = await orchestratorAutomationsClient.removeTrigger(user.ownerUserId, id)
      revalidatePath(pagePath('/automations/schedules'))
      const details = await virtualMachineAuditDetails(user, trigger.target)
      recordAutomationAudit(user.ownerUserId, 'automation.trigger.delete', trigger.id, trigger.name, details)
      return trigger
    },
    { fallbackMessage: 'Could not delete the trigger.', logLabel: 'deleteAutomationTriggerAction' }
  )

export const runAutomationTriggerAction = async (triggerId: string) =>
  runSafeAction(
    async () => {
      const { id } = parseActionInput(triggerTarget, { id: triggerId })
      const user = await requireAutomationUser('automations:run')
      const trigger = await orchestratorAutomationsClient.getTrigger(user.ownerUserId, id)
      if (trigger.target.kind === 'device' && trigger.triggerConfig.startPolicy !== 'require-running')
        assertAutomationPermission(user, 'applications:start')
      await requireSchedulableWorkflow(user, trigger.automationId, trigger.target, trigger)
      const run = await orchestratorAutomationsClient.runTrigger(user.ownerUserId, id).catch((error: unknown) => {
        throw runNowError(error)
      })
      revalidatePath(pagePath('/automations/schedules'))
      revalidatePath(pagePath('/automations/workflows'))
      revalidatePath(pagePath('/automations/workflows/[id]', { id: run.automationId }))
      recordAutomationAudit(user.ownerUserId, 'automation.trigger.run', id, id, {
        runId: run.id,
        targetDeviceId: run.targetDeviceId,
        ...(await virtualMachineAuditDetails(user, trigger.target))
      })
      return run
    },
    { fallbackMessage: 'Could not run the trigger.', logLabel: 'runAutomationTriggerAction' }
  )

export const setAutomationTriggersEnabledAction = async (triggerIds: string[], enabled: boolean) =>
  runBulk(triggerIds, id => updateAutomationTriggerAction(id, { enabled }))

export const deleteAutomationTriggersAction = async (triggerIds: string[]) =>
  runBulk(triggerIds, deleteAutomationTriggerAction)

export const runAutomationTriggersAction = async (triggerIds: string[]) =>
  runBulk(triggerIds, runAutomationTriggerAction)
