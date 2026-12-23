import type { WorkflowTargetRef } from '@rebroid/core/automation/targets'
import type { WebhookMethod } from '@rebroid/core/automation/webhook'

export interface WebhookSettings {
  allowedMethods: WebhookMethod[]
  expiresAt: string | null
}

/** The machine of a listener: `target`, or a device by its id alone. The other fields are for devices, which need a start policy. */
interface WebhookMachine {
  target?: WorkflowTargetRef
  targetDeviceId?: string
  profileMode?: 'persistent' | 'temporary'
  profileName?: string
  startPolicy?: 'require-running' | 'start-if-needed'
}
export interface NewWebhookListener extends WebhookMachine {
  workflowRevision: number
  workflowId: string
  values?: Record<string, string>
  secretChanges?: Record<string, string | null>
  mappings: Record<string, string>
}
/** Without a machine the saved one stays. A machine replaces everything that was saved about the old one. */
export interface UpdateWebhookListener extends WebhookMachine {
  workflowRevision: number
  revision: number
  mappings?: Record<string, string>
  values?: Record<string, string>
  secretChanges?: Record<string, string | null>
}
export interface WebhookListener extends Omit<NewWebhookListener, 'secretChanges' | 'workflowRevision'> {
  target: WorkflowTargetRef
  /** The UUID of a virtual machine, which only `target` tells apart from the same one on another host. */
  targetDeviceId: string
  startPolicy: 'require-running' | 'start-if-needed'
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
    /** Set for a machine that is not a device. */
    target?: WorkflowTargetRef
    /** Why the machine was unavailable, as `scheduleSkipReason` reads it. */
    reason?: string
    listenerId: string
    workflowId: string
    runId?: string
    status: 'queued' | 'target_busy' | 'invalid_inputs' | 'workflow_changed' | 'unavailable'
  }>
}
