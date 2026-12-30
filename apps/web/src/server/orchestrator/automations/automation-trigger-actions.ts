'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { runBulk } from '@/server/actions/run-bulk'
import { runSafeAction } from '@/server/actions/safe-action'
import { parseActionInput } from '@/server/actions/validated-action'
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
import { assertMayUseKind } from './target-permissions'
import type { SaveAutomationTriggerInput, UpdateAutomationTriggerInput } from '@/shared/contracts/automation'

const triggerTarget = z.object({ id: automationId })

/** Refused with the message for a device that was not chosen. */
const noDevice = { kind: 'device', id: '' } as const

const profileOf = ({ profileMode, profileName }: ProfileChoice): ProfileChoice => ({ profileMode, profileName })

/** The form adds the revision it was opened with. */
const isPause = ({ enabled, inputRevision: _, ...rest }: UpdateAutomationTriggerInput) =>
  enabled === false && Object.keys(rest).length === 0

export const createAutomationTriggerAction = async (request: SaveAutomationTriggerInput) =>
  runSafeAction(
    async () => {
      const input = parseActionInput(createTriggerInput, request)
      const user = await requireAutomationUser('automations:manage')
      await admitStart(user, {
        workflowId: input.automationId,
        target: scheduleTarget(input) ?? noDevice,
        device: profileOf(input),
        by: 'plan'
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
    },
    { fallbackMessage: 'Could not create the trigger.', logLabel: 'createAutomationTriggerAction' }
  )

export const updateAutomationTriggerAction = async (triggerId: string, request: UpdateAutomationTriggerInput) =>
  runSafeAction(
    async () => {
      const { id } = parseActionInput(triggerTarget, { id: triggerId })
      const input = parseActionInput(updateTriggerInput, request)
      const user = await requireAutomationUser('automations:manage')
      const current = await orchestratorAutomationsClient.getTrigger(user.ownerUserId, id)
      const patch = Object.fromEntries(Object.entries(input).filter(([, value]) => value !== undefined))
      // Pausing runs nothing, so a schedule that can no longer run is paused like any other.
      if (!isPause(patch)) {
        // Also when it can no longer run, which skips the checks of its workflow below.
        assertMayUseKind(user, current.target.kind)
        const effective = { ...current, ...patch }
        const target = scheduleTarget(input) ?? current.target
        const stored =
          effective.automationId === current.automationId &&
          workflowTargetKey(target) === workflowTargetKey(current.target)
        await admitStart(user, {
          workflowId: effective.automationId,
          target,
          device: profileOf(effective),
          by: 'plan',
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
      const details = await targetAuditDetails(user, trigger.target)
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
      await admitStart(user, {
        workflowId: trigger.automationId,
        target: trigger.target,
        device: profileOf(trigger),
        by: 'plan'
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
    },
    { fallbackMessage: 'Could not run the trigger.', logLabel: 'runAutomationTriggerAction' }
  )

export const setAutomationTriggersEnabledAction = async (triggerIds: string[], enabled: boolean) =>
  runBulk(triggerIds, id => updateAutomationTriggerAction(id, { enabled }))

export const deleteAutomationTriggersAction = async (triggerIds: string[]) =>
  runBulk(triggerIds, deleteAutomationTriggerAction)

export const runAutomationTriggersAction = async (triggerIds: string[]) =>
  runBulk(triggerIds, runAutomationTriggerAction)
