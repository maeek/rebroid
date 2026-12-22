'use server'

import { webhookMethods, type WebhookMethod } from '@rebroid/core/automation/webhook'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { runBulk } from '@/server/actions/run-bulk'
import { runSafeAction } from '@/server/actions/safe-action'
import { parseActionInput } from '@/server/actions/validated-action'
import { PublicActionError } from '@/server/errors/public-action-error'
import { OrchestratorRequestError } from '@/server/orchestrator/request'
import { pagePath } from '@/shared/navigation/path'
import {
  requireAutomationUser,
  assertAutomationPermission,
  requireRunnableWorkflow,
  recordAutomationAudit
} from './action-helpers'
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
const newListenerInput = z.strictObject({
  workflowRevision,
  workflowId: automationId,
  targetDeviceId: automationId,
  profileMode: profileMode.optional(),
  profileName: profileName.optional(),
  startPolicy,
  values: workflowInputValues.optional(),
  secretChanges: workflowSecretChanges.optional(),
  mappings: payloadMappings
}) satisfies z.ZodType<NewWebhookListener>
const listenerPatchInput = z.strictObject({
  workflowRevision,
  revision: z.int().positive(),
  mappings: payloadMappings.optional(),
  values: workflowInputValues.optional(),
  secretChanges: workflowSecretChanges.optional()
}) satisfies z.ZodType<UpdateWebhookListener>

const read = <T>(fn: (owner: string) => Promise<T>) =>
  runSafeAction(
    async () => {
      const actor = await requireAutomationUser('automations:manage')
      return fn(actor.ownerUserId)
    },
    { fallbackMessage: 'Could not load webhooks.', logLabel: 'webhook.read' }
  )

const change = <T>(action: string, fn: (owner: string) => Promise<{ value: T; id: string }>) =>
  runSafeAction(
    async () => {
      const user = await requireAutomationUser('automations:manage')
      const { id, value } = await fn(user.ownerUserId)
      recordAutomationAudit(user.ownerUserId, action, id, 'Webhook')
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
  change('webhook.settings', async owner => {
    const { id } = parseActionInput(endpointTarget, { id: endpointId })
    const settings = parseActionInput(settingsInput, requested)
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
  change('webhook.rotate', async owner => {
    const { id } = parseActionInput(endpointTarget, { id: endpointId })
    return { value: await webhookClient.rotate(owner, id), id }
  })
export const setWebhookEnabledAction = async (endpointId: string, requestedEnabled: boolean) =>
  change(requestedEnabled ? 'webhook.enable' : 'webhook.disable', async owner => {
    const { id, enabled } = parseActionInput(endpointTarget.extend({ enabled: z.boolean() }), {
      id: endpointId,
      enabled: requestedEnabled
    })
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
      assertAutomationPermission(user, 'automations:run')
      if (input.startPolicy === 'start-if-needed') assertAutomationPermission(user, 'applications:start')
      await requireRunnableWorkflow(user, input.workflowId, input)
      const result = await webhookClient.addListener(user.ownerUserId, id, input)
      recordAutomationAudit(user.ownerUserId, 'webhook.listener.add', id, 'Webhook', {
        workflowId: input.workflowId,
        targetDeviceId: input.targetDeviceId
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
  change('webhook.listener.update', async owner => {
    const { id, listenerId } = parseActionInput(listenerTarget, { id: endpointId, listenerId: requestedListenerId })
    const input = parseActionInput(listenerPatchInput, request)
    return {
      value: await webhookClient.updateListener(owner, id, listenerId, input),
      id
    }
  })
