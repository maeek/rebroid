'use server'

import {
  createWebhookListenerSchema,
  createWebhookSchema,
  updateWebhookListenerSchema,
  updateWebhookSettingsSchema,
  type WebhookMachine
} from '@rebroid/core/contracts/workflow-webhooks'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { runBulk } from '@/server/actions/run-bulk'
import { runSafeAction } from '@/server/actions/safe-action'
import { parseActionInput } from '@/server/actions/validated-action'
import { PublicActionError } from '@/server/errors/public-action-error'
import { OrchestratorRequestError } from '@/server/orchestrator/request'
import { pagePath } from '@/shared/navigation/path'
import { requireAutomationUser, assertAutomationPermission, recordAutomationAudit } from './action-helpers'
import { automationId } from './action-input'
import { machineRefusalError } from './run-refusal'
import { scheduleTarget } from './schedule-target'
import { admitStart } from './start-admission'
import { targetAuditDetails } from './target-audit'
import { assertMayUseKind } from './target-permissions'
import { webhookClient } from './webhook-client'
import type { NewWebhookListener, UpdateWebhookListener, WebhookSettings } from '@/shared/contracts/webhooks'
import type { WorkflowTargetRef } from '@rebroid/core/automation/targets'
import type { WebhookMethod } from '@rebroid/core/automation/webhook'

const endpointTarget = z.object({ id: automationId })
const listenerTarget = endpointTarget.extend({ listenerId: automationId })
const webhookName = createWebhookSchema.shape.name

type AutomationUser = Awaited<ReturnType<typeof requireAutomationUser>>

/** Checks the machine that somebody picks for a listener as for a schedule. A webhook never starts one on a container. */
const assertPickedMachine = async (
  user: AutomationUser,
  workflowId: string,
  target: WorkflowTargetRef,
  { profileMode, profileName, startPolicy }: WebhookMachine
) => {
  if (target.kind === 'container') {
    throw new PublicActionError('Webhooks cannot start workflows for Docker containers.', {
      code: 'validation',
      status: 400
    })
  }
  assertAutomationPermission(user, 'automations:run')
  await admitStart(user, { workflowId, target, device: { profileMode, profileName, startPolicy }, by: 'plan' })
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
    const { name, allowedMethods, expiresAt } = parseActionInput(createWebhookSchema, {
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
    const settings = parseActionInput(updateWebhookSettingsSchema, requested)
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
      const input = parseActionInput(createWebhookListenerSchema, request)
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
    const input = parseActionInput(updateWebhookListenerSchema, request)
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
