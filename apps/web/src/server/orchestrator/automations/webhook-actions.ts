'use server'

import { revalidatePath } from 'next/cache'
import { runSafeAction } from '@/server/actions/safe-action'
import { PublicActionError } from '@/server/errors/public-action-error'
import { OrchestratorRequestError } from '@/server/orchestrator/request'
import {
  requireAutomationUser,
  assertAutomationPermission,
  requireRunnableWorkflow,
  recordAutomationAudit
} from './action-helpers'
import { webhookClient } from './webhook-client'
import type { NewWebhookListener, UpdateWebhookListener, WebhookSettings } from '@/shared/contracts/webhooks'
import type { WebhookMethod } from '@rebroid/core/automation/webhook'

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
      revalidatePath('/automations/webhooks')
      revalidatePath('/automations/webhooks/' + encodeURIComponent(id))
      return value
    },
    { fallbackMessage: 'Could not save the webhook change.', logLabel: action }
  )

export const listWebhooksAction = async () => read(owner => webhookClient.list(owner))
export const listWebhookDeliveriesAction = async (id: string) => read(owner => webhookClient.deliveries(owner, id))

export const createWebhookAction = async (name: string, allowedMethods?: WebhookMethod[], expiresAt?: string | null) =>
  change('webhook.create', async owner => {
    const value = await webhookClient.create(owner, name, allowedMethods, expiresAt)
    return { value, id: value.endpoint.id }
  })
export const renameWebhookAction = async (id: string, name: string) =>
  change('webhook.rename', async owner => ({ value: await webhookClient.rename(owner, id, name), id }))
export const updateWebhookSettingsAction = async (id: string, settings: Partial<WebhookSettings>) =>
  change('webhook.settings', async owner => ({ value: await webhookClient.updateSettings(owner, id, settings), id }))
export const copyWebhookLinkAction = async (id: string) =>
  runSafeAction(
    async () => {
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
export const rotateWebhookAction = async (id: string) =>
  change('webhook.rotate', async owner => ({ value: await webhookClient.rotate(owner, id), id }))
export const setWebhookEnabledAction = async (id: string, enabled: boolean) =>
  change('webhook.enable', async owner => ({ value: await webhookClient.setEnabled(owner, id, enabled), id }))
export const deleteWebhookAction = async (id: string) =>
  change('webhook.delete', async owner => ({ value: await webhookClient.remove(owner, id), id }))
export const addWebhookListenerAction = async (id: string, input: NewWebhookListener) =>
  runSafeAction(
    async () => {
      const user = await requireAutomationUser('automations:manage')
      assertAutomationPermission(user, 'automations:run')
      if (input.startPolicy === 'start-if-needed') assertAutomationPermission(user, 'applications:start')
      await requireRunnableWorkflow(user, input.workflowId, input)
      const result = await webhookClient.addListener(user.ownerUserId, id, input)
      recordAutomationAudit(user.ownerUserId, 'webhook.listener.add', id, 'Webhook', {
        workflowId: input.workflowId,
        targetDeviceId: input.targetDeviceId
      })
      revalidatePath('/automations/webhooks')
      revalidatePath('/automations/webhooks/' + encodeURIComponent(id))
      return result
    },
    { fallbackMessage: 'Could not add the webhook listener.', logLabel: 'webhook.listener.add' }
  )

export const removeWebhookListenerAction = async (id: string, listenerId: string) =>
  change('webhook.listener.remove', async owner => ({
    value: await webhookClient.removeListener(owner, id, listenerId),
    id
  }))

export const updateWebhookListenerAction = async (id: string, listenerId: string, input: UpdateWebhookListener) =>
  change('webhook.listener.update', async owner => ({
    value: await webhookClient.updateListener(owner, id, listenerId, input),
    id
  }))
