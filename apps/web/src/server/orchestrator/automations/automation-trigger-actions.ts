'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { runBulk } from '@/server/actions/run-bulk'
import { runSafeAction } from '@/server/actions/safe-action'
import { parseActionInput } from '@/server/actions/validated-action'
import { pagePath } from '@/shared/navigation/path'
import {
  assertAutomationPermission,
  requireRunnableWorkflow,
  recordAutomationAudit,
  requireAutomationUser
} from './action-helpers'
import { automationId, createTriggerInput, updateTriggerInput } from './action-input'
import { orchestratorAutomationsClient } from './client'
import type { SaveAutomationTriggerInput } from '@/shared/contracts/automation'

const triggerTarget = z.object({ id: automationId })

export const createAutomationTriggerAction = async (request: SaveAutomationTriggerInput) =>
  runSafeAction(
    async () => {
      const input = parseActionInput(createTriggerInput, request)
      const user = await requireAutomationUser('automations:manage')
      await requireRunnableWorkflow(user, input.automationId, input)
      const trigger = await orchestratorAutomationsClient.createTrigger(user.ownerUserId, input)
      revalidatePath(pagePath('/automations/schedules'))
      recordAutomationAudit(user.ownerUserId, 'automation.trigger.create', trigger.id, trigger.name, {
        automationId: trigger.automationId,
        targetDeviceId: trigger.targetDeviceId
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
      const effective = { ...current, ...patch }
      const stored =
        effective.automationId === current.automationId && effective.targetDeviceId === current.targetDeviceId
      await requireRunnableWorkflow(user, effective.automationId, effective, { stored })
      const trigger = await orchestratorAutomationsClient.updateTrigger(user.ownerUserId, id, patch)
      revalidatePath(pagePath('/automations/schedules'))
      recordAutomationAudit(user.ownerUserId, 'automation.trigger.update', trigger.id, trigger.name, {
        fields: Object.keys(patch)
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
      recordAutomationAudit(user.ownerUserId, 'automation.trigger.delete', trigger.id, trigger.name)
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
      if (trigger.triggerConfig.startPolicy !== 'require-running')
        assertAutomationPermission(user, 'applications:start')
      await requireRunnableWorkflow(user, trigger.automationId, trigger)
      const run = await orchestratorAutomationsClient.runTrigger(user.ownerUserId, id)
      revalidatePath(pagePath('/automations/schedules'))
      revalidatePath(pagePath('/automations/workflows'))
      revalidatePath(pagePath('/automations/workflows/[id]', { id: run.automationId }))
      recordAutomationAudit(user.ownerUserId, 'automation.trigger.run', id, id, {
        runId: run.id,
        targetDeviceId: run.targetDeviceId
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
