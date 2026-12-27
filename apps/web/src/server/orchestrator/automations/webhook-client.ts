import {
  issuedWebhookSchema,
  removedWebhookSchema,
  webhookCapabilitySchema,
  webhookDeliveryReceiptSchema,
  webhookDeliverySchema,
  webhookEndpointSchema,
  webhookEndpointSummarySchema,
  workflowWebhookDeliverySchema
} from '@rebroid/core/contracts/workflow-webhooks'
import 'server-only'
import { z } from 'zod'
import { encodePathSegment } from '../path-segment'
import { emptyRequest, jsonRequest } from '../request'
import type { NewWebhookListener, UpdateWebhookListener, WebhookSettings } from '@/shared/contracts/webhooks'
import type { WebhookMethod } from '@rebroid/core/automation/webhook'

const path = (owner: string, segments: string[] = []) =>
  `/workflow-webhooks${segments.map(value => '/' + encodePathSegment(value)).join('')}?${new URLSearchParams({ ownerUserId: owner })}`
export const webhookClient = {
  list: (owner: string) => emptyRequest(path(owner), z.array(webhookEndpointSchema)),
  listSummaries: (owner: string) => emptyRequest(path(owner, ['summaries']), z.array(webhookEndpointSummarySchema)),
  get: (owner: string, id: string) => emptyRequest(path(owner, [id]), webhookEndpointSchema),
  create: (owner: string, name: string, allowedMethods?: WebhookMethod[], expiresAt?: string | null) =>
    jsonRequest(path(owner), 'POST', { name, allowedMethods, expiresAt }, issuedWebhookSchema),
  rename: (owner: string, id: string, name: string) =>
    jsonRequest(path(owner, [id, 'name']), 'PATCH', { name }, webhookEndpointSchema),
  updateSettings: (owner: string, id: string, settings: Partial<WebhookSettings>) =>
    jsonRequest(path(owner, [id, 'settings']), 'PATCH', settings, webhookEndpointSchema),
  copyUrl: (owner: string, id: string) =>
    emptyRequest(path(owner, [id, 'copy-url']), webhookCapabilitySchema, { method: 'POST' }),
  rotate: (owner: string, id: string) => jsonRequest(path(owner, [id, 'rotate']), 'POST', {}, issuedWebhookSchema),
  setEnabled: (owner: string, id: string, enabled: boolean) =>
    jsonRequest(path(owner, [id]), 'PATCH', { enabled }, webhookEndpointSchema),
  remove: (owner: string, id: string) => emptyRequest(path(owner, [id]), removedWebhookSchema, { method: 'DELETE' }),
  addListener: (owner: string, id: string, input: NewWebhookListener) =>
    jsonRequest(path(owner, [id, 'listeners']), 'POST', input, webhookEndpointSchema),
  updateListener: (owner: string, id: string, listener: string, input: UpdateWebhookListener) =>
    jsonRequest(path(owner, [id, 'listeners', listener]), 'PATCH', input, webhookEndpointSchema),
  removeListener: (owner: string, id: string, listener: string) =>
    emptyRequest(path(owner, [id, 'listeners', listener]), webhookEndpointSchema, { method: 'DELETE' }),
  workflowDeliveries: (owner: string, workflowId: string) =>
    emptyRequest(path(owner, ['workflows', workflowId, 'deliveries']), z.array(workflowWebhookDeliverySchema)),
  deliveries: (owner: string, id: string) =>
    emptyRequest(path(owner, [id, 'deliveries']), z.array(webhookDeliverySchema)),
  deliver: (capability: string, raw: string, idempotencyKey: string | undefined, requestId: string, method: string) =>
    jsonRequest(
      '/workflow-webhooks/deliver',
      'POST',
      { capability, raw, idempotencyKey, method },
      webhookDeliveryReceiptSchema,
      { headers: { 'x-request-id': requestId } }
    )
}
