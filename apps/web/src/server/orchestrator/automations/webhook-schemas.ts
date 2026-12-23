import { workflowTargetSchema } from '@rebroid/core/automation/targets'
import { webhookMethods } from '@rebroid/core/automation/webhook'
import { z } from 'zod'
import { contractObject } from '../response-schema'
import type {
  WebhookDelivery,
  WebhookEndpoint,
  WebhookEndpointSummary,
  WebhookListener
} from '@/shared/contracts/webhooks'

// The webhook routes are outside the generated OpenAPI contract, so these schemas follow the web types.
const stringRecord = z.record(z.string(), z.string())

const webhookListenerSchema = contractObject<WebhookListener>()({
  id: z.string(),
  revision: z.number(),
  needsReview: z.boolean().optional(),
  configuredSecrets: z.array(z.string()),
  workflowId: z.string(),
  target: workflowTargetSchema,
  targetDeviceId: z.string(),
  profileMode: z.enum(['persistent', 'temporary']).optional(),
  profileName: z.string().optional(),
  startPolicy: z.enum(['require-running', 'start-if-needed']),
  values: stringRecord.optional(),
  mappings: stringRecord
})

export const webhookEndpointSchema = contractObject<WebhookEndpoint>()({
  id: z.string(),
  name: z.string(),
  enabled: z.boolean(),
  allowedMethods: z.array(z.enum(webhookMethods)),
  expiresAt: z.string().nullable(),
  affectedWorkflows: z.array(z.string()).optional(),
  listeners: z.array(webhookListenerSchema)
})

export const webhookEndpointSummarySchema = contractObject<WebhookEndpointSummary>()({
  id: z.string(),
  name: z.string(),
  enabled: z.boolean(),
  expiresAt: z.string().nullable(),
  affectedWorkflows: z.array(z.string()).optional(),
  listenerCount: z.number(),
  lastTriggeredAt: z.string().nullable()
})

export const issuedWebhookSchema = contractObject<{ endpoint: WebhookEndpoint; capability: string }>()({
  endpoint: webhookEndpointSchema,
  capability: z.string().min(1)
})

export const webhookCapabilitySchema = contractObject<{ capability: string }>()({ capability: z.string().min(1) })

export const removedWebhookSchema = contractObject<{ id: string }>()({ id: z.string() })

const webhookDeliveryShape = {
  id: z.string(),
  createdAt: z.string(),
  outcomes: z.array(
    z.looseObject({
      targetDeviceId: z.string().optional(),
      target: workflowTargetSchema.optional(),
      reason: z.string().optional(),
      listenerId: z.string(),
      workflowId: z.string(),
      runId: z.string().optional(),
      status: z.enum(['queued', 'target_busy', 'invalid_inputs', 'workflow_changed', 'unavailable'])
    })
  )
}

export const webhookDeliverySchema = contractObject<WebhookDelivery>()(webhookDeliveryShape)

export const workflowWebhookDeliverySchema = contractObject<
  WebhookDelivery & { endpointId: string; endpointName: string }
>()({ ...webhookDeliveryShape, endpointId: z.string(), endpointName: z.string() })

export const webhookDeliveryReceiptSchema = contractObject<{ deliveryId: string }>()({ deliveryId: z.string() })
