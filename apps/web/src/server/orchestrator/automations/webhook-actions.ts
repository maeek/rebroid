'use server'

import { workflowTargetSchema, type WorkflowTargetRef } from '@rebroid/core/automation/targets'
import { webhookMethods, type WebhookMethod } from '@rebroid/core/automation/webhook'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { runBulk } from '@/server/actions/run-bulk'
import { runSafeAction } from '@/server/actions/safe-action'
import { parseActionInput } from '@/server/actions/validated-action'
import { PublicActionError } from '@/server/errors/public-action-error'
import { OrchestratorRequestError } from '@/server/orchestrator/request'
import { pagePath } from '@/shared/navigation/path'
import { requireAutomationUser, assertAutomationPermission, recordAutomationAudit } from './action-helpers'
import {
  automationId,
  profileMode,
  profileName,
  startPolicy,
  workflowInputKey,
  workflowInputValues,
  workflowRevision,
  workflowSecretChanges
} from './action-input'
import { machineRefusalError, requireSchedulableWorkflow, scheduleTarget } from './schedule-target'
import { targetAuditDetails } from './target-audit'
import { assertMayUseKind } from './target-permissions'
import { webhookClient } from './webhook-client'
import type { NewWebhookListener, UpdateWebhookListener, WebhookSettings } from '@/shared/contracts/webhooks'

const endpointTarget = z.object({ id: automationId })
const listenerTarget = endpointTarget.extend({ listenerId: automationId })
const webhookName = z.string().min(1).max(120)
const allowedMethodsInput = z
  .array(z.enum(webhookMethods))
  .min(1)
  .max(webhookMethods.length)
  .refine(methods => new Set(methods).size === methods.length)
const expiresAtInput = z.iso.datetime({ offset: true }).nullable()
const createInput = z.object({
  name: webhookName,
  allowedMethods: allowedMethodsInput.optional(),
  expiresAt: expiresAtInput.optional()
})
const settingsInput = z.strictObject({
  allowedMethods: allowedMethodsInput.optional(),
  expiresAt: expiresAtInput.optional()
}) satisfies z.ZodType<Partial<WebhookSettings>>
const payloadMappings = z
  .record(
    workflowInputKey,
    z
      .string()
      .max(512)
      .regex(/^(?:\/(?:[^~/]|~[01])*)*$/)
  )
  .refine(mappings => Object.keys(mappings).length <= 32)
const machineInput = {
  target: workflowTargetSchema.optional(),
  targetDeviceId: automationId.optional(),
  profileMode: profileMode.optional(),
  profileName: profileName.optional(),
  startPolicy: startPolicy.optional()
}
type MachineInput = Pick<UpdateWebhookListener, keyof typeof machineInput>
const isOneMachine = (input: MachineInput) => {
  if (Boolean(input.target) === Boolean(input.targetDeviceId)) return false
  if (!input.target || input.target.kind === 'device') return input.startPolicy !== undefined
  return !input.profileMode && !input.profileName && input.startPolicy !== 'start-if-needed'
}
const namesNoMachine = (input: MachineInput) =>
  Object.keys(machineInput).every(key => input[key as keyof MachineInput] === undefined)
const listenerValues = { values: workflowInputValues.optional(), secretChanges: workflowSecretChanges.optional() }
const newListenerInput = z
  .strictObject({
    workflowRevision,
    workflowId: automationId,
    ...machineInput,
    ...listenerValues,
    mappings: payloadMappings
  })
  .refine(isOneMachine) satisfies z.ZodType<NewWebhookListener>
const listenerPatchInput = z
  .strictObject({
    workflowRevision,
    revision: z.int().positive(),
    ...machineInput,
    ...listenerValues,
    mappings: payloadMappings.optional()
  })
  .refine(input => namesNoMachine(input) || isOneMachine(input)) satisfies z.ZodType<UpdateWebhookListener>

type AutomationUser = Awaited<ReturnType<typeof requireAutomationUser>>

/** Checks the machine that somebody picks for a listener as for a schedule. A webhook never starts one on a container. */
const assertPickedMachine = async (
  user: AutomationUser,
  workflowId: string,
  target: WorkflowTargetRef,
  options: MachineInput
) => {
  if (target.kind === 'container') {
    throw new PublicActionError('Webhooks cannot start workflows for Docker containers.', {
      code: 'validation',
      status: 400
    })
  }
  assertAutomationPermission(user, 'automations:run')
  if (options.startPolicy === 'start-if-needed') assertAutomationPermission(user, 'applications:start')
  await requireSchedulableWorkflow(user, workflowId, target, options)
}

const refuseMachine = (error: unknown) => {
  throw machineRefusalError(error)
}

const listenerAuditDetails = async (user: AutomationUser, target: WorkflowTargetRef) =>
  target.kind === 'device' ? { targetDeviceId: target.id } : targetAuditDetails(user, target)

/**
 * A new URL, a longer life or another method can make a webhook start its workflows again, so a token needs what each
 * of their machines asks for. A person who is signed in needs no more than for the webhook itself.
 */
const assertTokenMayOpenWebhook = async (user: AutomationUser, id: string) => {
  if (user.tokenId === undefined) return
  const { listeners } = await webhookClient.get(user.ownerUserId, id)
  for (const { target } of listeners) assertMayUseKind(user, target.kind)
}

const read = <T>(fn: (owner: string) => Promise<T>) =>
  runSafeAction(
    async () => {
      const actor = await requireAutomationUser('automations:manage')
      return fn(actor.ownerUserId)
    },
    { fallbackMessage: 'Could not load webhooks.', logLabel: 'webhook.read' }
  )

const change = <T>(
  action: string,
  fn: (owner: string, user: AutomationUser) => Promise<{ value: T; id: string; details?: Record<string, unknown> }>
) =>
  runSafeAction(
    async () => {
      const user = await requireAutomationUser('automations:manage')
      const { id, value, details } = await fn(user.ownerUserId, user)
      recordAutomationAudit(user.ownerUserId, action, id, 'Webhook', details)
      revalidatePath(pagePath('/automations/webhooks'))
      revalidatePath(pagePath('/automations/webhooks/[id]', { id }))
      return value
    },
    { fallbackMessage: 'Could not save the webhook change.', logLabel: action }
  )

export const listWebhooksAction = async () => read(owner => webhookClient.list(owner))
export const listWebhookDeliveriesAction = async (endpointId: string) =>
  read(owner => {
    const { id } = parseActionInput(endpointTarget, { id: endpointId })
    return webhookClient.deliveries(owner, id)
  })

export const createWebhookAction = async (
  requestedName: string,
  requestedMethods?: WebhookMethod[],
  requestedExpiry?: string | null
) =>
  change('webhook.create', async owner => {
    const { name, allowedMethods, expiresAt } = parseActionInput(createInput, {
      name: requestedName,
      allowedMethods: requestedMethods,
      expiresAt: requestedExpiry
    })
    const value = await webhookClient.create(owner, name, allowedMethods, expiresAt)
    return { value, id: value.endpoint.id }
  })
export const renameWebhookAction = async (endpointId: string, requestedName: string) =>
  change('webhook.rename', async owner => {
    const { id, name } = parseActionInput(endpointTarget.extend({ name: webhookName }), {
      id: endpointId,
      name: requestedName
    })
    return { value: await webhookClient.rename(owner, id, name), id }
  })
export const updateWebhookSettingsAction = async (endpointId: string, requested: Partial<WebhookSettings>) =>
  change('webhook.settings', async (owner, user) => {
    const { id } = parseActionInput(endpointTarget, { id: endpointId })
    const settings = parseActionInput(settingsInput, requested)
    await assertTokenMayOpenWebhook(user, id)
    return { value: await webhookClient.updateSettings(owner, id, settings), id }
  })
export const copyWebhookLinkAction = async (endpointId: string) =>
  runSafeAction(
    async () => {
      const { id } = parseActionInput(endpointTarget, { id: endpointId })
      const { ownerUserId } = await requireAutomationUser('automations:manage')
      try {
        const { capability } = await webhookClient.copyUrl(ownerUserId, id)
        recordAutomationAudit(ownerUserId, 'webhook.copy-url', id, 'Webhook')
        return { deliveryPath: '/hooks/' + encodeURIComponent(capability) }
      } catch (error) {
        if (error instanceof OrchestratorRequestError && error.status === 409) {
          throw new PublicActionError(
            'This webhook predates saved links. Rotate its URL once and update your sender to enable copying.',
            { code: 'conflict', status: 409 }
          )
        }
        throw error
      }
    },
    { fallbackMessage: 'Could not copy the webhook link.', logLabel: 'webhook.copy-url' }
  )
export const rotateWebhookAction = async (endpointId: string) =>
  change('webhook.rotate', async (owner, user) => {
    const { id } = parseActionInput(endpointTarget, { id: endpointId })
    await assertTokenMayOpenWebhook(user, id)
    return { value: await webhookClient.rotate(owner, id), id }
  })
export const setWebhookEnabledAction = async (endpointId: string, requestedEnabled: boolean) =>
  change(requestedEnabled ? 'webhook.enable' : 'webhook.disable', async (owner, user) => {
    const { id, enabled } = parseActionInput(endpointTarget.extend({ enabled: z.boolean() }), {
      id: endpointId,
      enabled: requestedEnabled
    })
    if (enabled) await assertTokenMayOpenWebhook(user, id)
    return { value: await webhookClient.setEnabled(owner, id, enabled), id }
  })
export const deleteWebhookAction = async (endpointId: string) =>
  change('webhook.delete', async owner => {
    const { id } = parseActionInput(endpointTarget, { id: endpointId })
    return { value: await webhookClient.remove(owner, id), id }
  })
export const setWebhooksEnabledAction = async (endpointIds: string[], enabled: boolean) =>
  runBulk(endpointIds, id => setWebhookEnabledAction(id, enabled))
export const deleteWebhooksAction = async (endpointIds: string[]) => runBulk(endpointIds, deleteWebhookAction)
export const addWebhookListenerAction = async (endpointId: string, request: NewWebhookListener) =>
  runSafeAction(
    async () => {
      const { id } = parseActionInput(endpointTarget, { id: endpointId })
      const input = parseActionInput(newListenerInput, request)
      const user = await requireAutomationUser('automations:manage')
      const target = scheduleTarget(input)!
      await assertPickedMachine(user, input.workflowId, target, input)
      const result = await webhookClient.addListener(user.ownerUserId, id, input).catch(refuseMachine)
      recordAutomationAudit(user.ownerUserId, 'webhook.listener.add', id, 'Webhook', {
        workflowId: input.workflowId,
        ...(await listenerAuditDetails(user, target))
      })
      revalidatePath(pagePath('/automations/webhooks'))
      revalidatePath(pagePath('/automations/webhooks/[id]', { id }))
      return result
    },
    { fallbackMessage: 'Could not add the webhook listener.', logLabel: 'webhook.listener.add' }
  )

export const removeWebhookListenerAction = async (endpointId: string, requestedListenerId: string) =>
  change('webhook.listener.remove', async owner => {
    const { id, listenerId } = parseActionInput(listenerTarget, { id: endpointId, listenerId: requestedListenerId })
    return {
      value: await webhookClient.removeListener(owner, id, listenerId),
      id
    }
  })

export const updateWebhookListenerAction = async (
  endpointId: string,
  requestedListenerId: string,
  request: UpdateWebhookListener
) =>
  change('webhook.listener.update', async (owner, user) => {
    const { id, listenerId } = parseActionInput(listenerTarget, { id: endpointId, listenerId: requestedListenerId })
    const input = parseActionInput(listenerPatchInput, request)
    const { listeners } = await webhookClient.get(owner, id)
    const current = listeners.find(listener => listener.id === listenerId)
    if (!current) throw new PublicActionError('Listener not found.', { code: 'not_found', status: 404 })
    // Saving also approves the workflow as it is now for the machine it already has.
    assertMayUseKind(user, current.target.kind)
    const target = scheduleTarget(input)
    if (target) await assertPickedMachine(user, current.workflowId, target, input)
    return {
      value: await webhookClient.updateListener(owner, id, listenerId, input).catch(refuseMachine),
      id,
      ...(target && { details: await listenerAuditDetails(user, target) })
    }
  })
