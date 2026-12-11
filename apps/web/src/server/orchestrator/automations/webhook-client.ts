import 'server-only'
import { encodePathSegment } from '../path-segment'
import { emptyRequest, jsonRequest, request } from '../request'
import type {
  NewWebhookListener,
  UpdateWebhookListener,
  WebhookEndpoint,
  WebhookEndpointSummary,
  WebhookSettings,
  WebhookDelivery
} from '@/shared/contracts/webhooks'
import type { WebhookMethod } from '@rebroid/core/automation/webhook'

const path = (owner: string, segments: string[] = []) =>
  `/workflow-webhooks${segments.map(value => '/' + encodePathSegment(value)).join('')}?${new URLSearchParams({ ownerUserId: owner })}`
type IssuedWebhook = { endpoint: WebhookEndpoint; capability: string }
export const webhookClient = {
  list: (owner: string) => emptyRequest<WebhookEndpoint[]>(path(owner)),
  listSummaries: (owner: string) => emptyRequest<WebhookEndpointSummary[]>(path(owner, ['summaries'])),
  get: (owner: string, id: string) => emptyRequest<WebhookEndpoint>(path(owner, [id])),
  create: (owner: string, name: string, allowedMethods?: WebhookMethod[], expiresAt?: string | null) =>
    jsonRequest<IssuedWebhook>(path(owner), 'POST', { name, allowedMethods, expiresAt }),
  rename: (owner: string, id: string, name: string) =>
    jsonRequest<WebhookEndpoint>(path(owner, [id, 'name']), 'PATCH', { name }),
  updateSettings: (owner: string, id: string, settings: Partial<WebhookSettings>) =>
    jsonRequest<WebhookEndpoint>(path(owner, [id, 'settings']), 'PATCH', settings),
  copyUrl: (owner: string, id: string) =>
    emptyRequest<{ capability: string }>(path(owner, [id, 'copy-url']), { method: 'POST' }),
  rotate: (owner: string, id: string) => jsonRequest<IssuedWebhook>(path(owner, [id, 'rotate']), 'POST', {}),
  setEnabled: (owner: string, id: string, enabled: boolean) =>
    jsonRequest<WebhookEndpoint>(path(owner, [id]), 'PATCH', { enabled }),
  remove: (owner: string, id: string) => request<{ id: string }>(path(owner, [id]), { method: 'DELETE' }),
  addListener: (owner: string, id: string, input: NewWebhookListener) =>
    jsonRequest<WebhookEndpoint>(path(owner, [id, 'listeners']), 'POST', input),
  updateListener: (owner: string, id: string, listener: string, input: UpdateWebhookListener) =>
    jsonRequest<WebhookEndpoint>(path(owner, [id, 'listeners', listener]), 'PATCH', input),
  removeListener: (owner: string, id: string, listener: string) =>
    request<WebhookEndpoint>(path(owner, [id, 'listeners', listener]), { method: 'DELETE' }),
  workflowDeliveries: (owner: string, workflowId: string) =>
    emptyRequest<Array<WebhookDelivery & { endpointId: string; endpointName: string }>>(
      path(owner, ['workflows', workflowId, 'deliveries'])
    ),
  deliveries: (owner: string, id: string) => emptyRequest<WebhookDelivery[]>(path(owner, [id, 'deliveries'])),
  deliver: (capability: string, raw: string, idempotencyKey: string | undefined, requestId: string, method: string) =>
    jsonRequest<{ deliveryId: string }>(
      '/workflow-webhooks/deliver',
      'POST',
      { capability, raw, idempotencyKey, method },
      { headers: { 'x-request-id': requestId } }
    )
}
