export const webhookMethods = ['POST', 'GET', 'PUT', 'PATCH', 'DELETE'] as const
export type WebhookMethod = (typeof webhookMethods)[number]
export interface WebhookSettings {
  allowedMethods: WebhookMethod[]
  expiresAt: string | null
}

export interface NewWebhookListener {
  workflowRevision: number
  workflowId: string
  targetDeviceId: string
  profileMode?: 'persistent' | 'temporary'
  profileName?: string
  startPolicy: 'require-running' | 'start-if-needed'
  values?: Record<string, string>
  secretChanges?: Record<string, string | null>
  mappings: Record<string, string>
}
export interface UpdateWebhookListener {
  workflowRevision: number
  revision: number
  mappings?: Record<string, string>
  values?: Record<string, string>
  secretChanges?: Record<string, string | null>
}
export interface WebhookListener extends Omit<NewWebhookListener, 'secretChanges' | 'workflowRevision'> {
  revision: number
  needsReview?: boolean
  configuredSecrets: string[]
  id: string
}
export interface WebhookEndpoint extends WebhookSettings {
  affectedWorkflows?: string[]
  id: string
  name: string
  enabled: boolean
  listeners: WebhookListener[]
}
export interface WebhookEndpointSummary extends Pick<
  WebhookEndpoint,
  'id' | 'name' | 'enabled' | 'expiresAt' | 'affectedWorkflows'
> {
  listenerCount: number
  lastTriggeredAt: string | null
}
export interface WebhookDelivery {
  id: string
  createdAt: string
  outcomes: Array<{
    targetDeviceId?: string
    listenerId: string
    workflowId: string
    runId?: string
    status: 'queued' | 'target_busy' | 'invalid_inputs' | 'workflow_changed' | 'unavailable'
  }>
}
