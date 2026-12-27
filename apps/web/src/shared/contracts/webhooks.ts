import type { UpdateWebhookSettings } from '@rebroid/core/contracts/workflow-webhooks'

export type {
  CreateWebhookListener as NewWebhookListener,
  UpdateWebhookListener,
  WebhookDelivery,
  WebhookEndpoint,
  WebhookEndpointSummary,
  WebhookListener
} from '@rebroid/core/contracts/workflow-webhooks'

export type WebhookSettings = Required<UpdateWebhookSettings>
