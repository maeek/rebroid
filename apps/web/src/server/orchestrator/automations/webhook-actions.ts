'use server'

import {
  createWebhookListenerSchema,
  createWebhookSchema,
  updateWebhookListenerSchema,
  updateWebhookSettingsSchema,
  type WebhookListener,
  type WebhookMachine
} from '@rebroid/core/contracts/workflow-webhooks'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { runBulk } from '@/server/actions/run-bulk'
import { runSafeAction } from '@/server/actions/safe-action'
import { serverAction } from '@/server/actions/server-action'
import { PublicActionError } from '@/server/errors/public-action-error'
import { OrchestratorRequestError } from '@/server/orchestrator/request'
import { pagePath } from '@/shared/navigation/path'
import { requireAutomationUser, assertAutomationPermission, recordAutomationAudit } from './action-helpers'
import { automationId } from './action-input'
import { isAssistant } from './assistant-rules'
import { machineRefusalError } from './run-refusal'
import { requireTarget, scheduleTarget } from './schedule-target'
import { admitStart } from './start-admission'
import { targetAuditDetails } from './target-audit'
import { assertMayUseKind } from './target-permissions'
import { webhookClient } from './webhook-client'
import type { WorkflowTargetRef } from '@rebroid/core/automation/targets'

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
 * Checks what a listener already runs, for a change that lets it run again. A delivery runs for the owner and asks no
 * rule for assistants, so an assistant needs every step of the workflow here, as for a schedule.
 */
const assertMayRunListener = async (user: AutomationUser, listener: WebhookListener) => {
  const { workflowId, profileMode, profileName, startPolicy } = listener
  const target = requireTarget(listener.target)
  assertMayUseKind(user, target.kind)
  if (!isAssistant(user.scopes)) return
  const device = { profileMode, profileName, startPolicy }
  await admitStart(user, { workflowId, target, device, by: 'plan', stored: true })
}

/**
 * A new URL, a longer life or another method can make a webhook start its workflows again, so a token needs what each
 * of their machines asks for. A person who is signed in needs no more than for the webhook itself.
 */
const assertTokenMayOpenWebhook = async (user: AutomationUser, id: string) => {
  if (user.tokenId === undefined) return
  const { listeners } = await webhookClient.get(user.ownerUserId, id)
  for (const listener of listeners) await assertMayRunListener(user, listener)
}

const requireWebhookManager = () => requireAutomationUser('automations:manage')

/** Names a change of a webhook in the audit log, and has the pages that show it read again. */
const webhookChanged = (user: AutomationUser, action: string, id: string, details?: Record<string, unknown>) => {
  recordAutomationAudit(user.ownerUserId, `webhook.${action}`, id, 'Webhook', details)
  revalidatePath(pagePath('/automations/webhooks'))
  revalidatePath(pagePath('/automations/webhooks/[id]', { id }))
}

const changeFailed = 'Could not save the webhook change.'

export const listWebhooksAction = async () =>
  runSafeAction(async () => webhookClient.list((await requireWebhookManager()).ownerUserId), {
    fallbackMessage: 'Could not load webhooks.',
    logLabel: 'webhook.read'
  })

export const listWebhookDeliveriesAction = serverAction({
  access: requireWebhookManager,
  input: automationId,
  failure: 'Could not load webhooks.',
  run: (id, { ownerUserId }) => webhookClient.deliveries(ownerUserId, id)
})

export const createWebhookAction = serverAction({
  access: requireWebhookManager,
  input: createWebhookSchema,
  failure: changeFailed,
  run: async ({ name, allowedMethods, expiresAt }, user) => {
    const created = await webhookClient.create(user.ownerUserId, name, allowedMethods, expiresAt)
    webhookChanged(user, 'create', created.endpoint.id)
    return created
  }
})

export const renameWebhookAction = serverAction({
  access: requireWebhookManager,
  input: createWebhookSchema.pick({ name: true }).extend({ id: automationId }),
  failure: changeFailed,
  run: async ({ id, name }, user) => {
    const renamed = await webhookClient.rename(user.ownerUserId, id, name)
    webhookChanged(user, 'rename', id)
    return renamed
  }
})

export const updateWebhookSettingsAction = serverAction({
  access: requireWebhookManager,
  input: z.strictObject({ id: automationId, settings: updateWebhookSettingsSchema }),
  failure: changeFailed,
  run: async ({ id, settings }, user) => {
    await assertTokenMayOpenWebhook(user, id)
    const saved = await webhookClient.updateSettings(user.ownerUserId, id, settings)
    webhookChanged(user, 'settings', id)
    return saved
  }
})

export const copyWebhookLinkAction = serverAction({
  access: requireWebhookManager,
  input: automationId,
  failure: 'Could not copy the webhook link.',
  run: async (id, { ownerUserId }) => {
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
  }
})

export const rotateWebhookAction = serverAction({
  access: requireWebhookManager,
  input: automationId,
  failure: changeFailed,
  run: async (id, user) => {
    await assertTokenMayOpenWebhook(user, id)
    const issued = await webhookClient.rotate(user.ownerUserId, id)
    webhookChanged(user, 'rotate', id)
    return issued
  }
})

export const setWebhookEnabledAction = serverAction({
  access: requireWebhookManager,
  input: z.strictObject({ id: automationId, enabled: z.boolean() }),
  failure: changeFailed,
  run: async ({ id, enabled }, user) => {
    if (enabled) await assertTokenMayOpenWebhook(user, id)
    const saved = await webhookClient.setEnabled(user.ownerUserId, id, enabled)
    webhookChanged(user, enabled ? 'enable' : 'disable', id)
    return saved
  }
})

export const deleteWebhookAction = serverAction({
  access: requireWebhookManager,
  input: automationId,
  failure: changeFailed,
  run: async (id, user) => {
    const removed = await webhookClient.remove(user.ownerUserId, id)
    webhookChanged(user, 'delete', id)
    return removed
  }
})

export const setWebhooksEnabledAction = async (endpointIds: string[], enabled: boolean) =>
  runBulk(endpointIds, id => setWebhookEnabledAction({ id, enabled }))

export const deleteWebhooksAction = async (endpointIds: string[]) => runBulk(endpointIds, deleteWebhookAction)

export const addWebhookListenerAction = serverAction({
  access: requireWebhookManager,
  input: z.strictObject({ id: automationId, listener: createWebhookListenerSchema }),
  failure: 'Could not add the webhook listener.',
  run: async ({ id, listener }, user) => {
    const target = requireTarget(scheduleTarget(listener))
    await assertPickedMachine(user, listener.workflowId, target, listener)
    const added = await webhookClient.addListener(user.ownerUserId, id, listener).catch(refuseMachine)
    webhookChanged(user, 'listener.add', id, {
      workflowId: listener.workflowId,
      ...(await listenerAuditDetails(user, target))
    })
    return added
  }
})

export const removeWebhookListenerAction = serverAction({
  access: requireWebhookManager,
  input: z.strictObject({ id: automationId, listenerId: automationId }),
  failure: changeFailed,
  run: async ({ id, listenerId }, user) => {
    const removed = await webhookClient.removeListener(user.ownerUserId, id, listenerId)
    webhookChanged(user, 'listener.remove', id)
    return removed
  }
})

export const updateWebhookListenerAction = serverAction({
  access: requireWebhookManager,
  input: z.strictObject({ id: automationId, listenerId: automationId, listener: updateWebhookListenerSchema }),
  failure: changeFailed,
  run: async ({ id, listenerId, listener }, user) => {
    const { listeners } = await webhookClient.get(user.ownerUserId, id)
    const current = listeners.find(candidate => candidate.id === listenerId)
    if (!current) throw new PublicActionError('Listener not found.', { code: 'not_found', status: 404 })
    const target = scheduleTarget(listener)
    if (target) {
      assertMayUseKind(user, requireTarget(current.target).kind)
      await assertPickedMachine(user, current.workflowId, target, listener)
    } else {
      // Saving also approves the workflow as it is now for the machine it already has.
      await assertMayRunListener(user, current)
    }
    const saved = await webhookClient.updateListener(user.ownerUserId, id, listenerId, listener).catch(refuseMachine)
    webhookChanged(user, 'listener.update', id, target && (await listenerAuditDetails(user, target)))
    return saved
  }
})
