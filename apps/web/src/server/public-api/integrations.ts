import { workflowTargetSchema } from '@rebroid/core/automation/targets'
import { webhookMethods } from '@rebroid/core/automation/webhook'
import { z } from 'zod'
import { parseRouteQuery } from '@/server/http/route-input'
import {
  createWebhookAction,
  deleteWebhookAction,
  listWebhooksAction,
  listWebhookDeliveriesAction,
  rotateWebhookAction,
  renameWebhookAction,
  updateWebhookSettingsAction,
  setWebhookEnabledAction,
  addWebhookListenerAction,
  updateWebhookListenerAction,
  removeWebhookListenerAction
} from '@/server/orchestrator/automations/webhook-actions'
import { saveShortcutAction, deleteWorkflowShortcutAction } from '@/server/shortcuts/actions'
import { readWorkflowShortcuts } from '@/server/shortcuts/queries'
import { workflowShortcutInput } from '@/server/shortcuts/schemas'
import { actionData, resource } from './operation'
import { assertNoDeviceOptions, namesAtMostOneMachine, oneMachineInput, machineScopeNote } from './target-input'

const workflowRevision = z.int().nonnegative().describe('The inputRevision of the workflow you reviewed.')
const machine = z.strictObject({
  ...oneMachineInput,
  profileMode: z.enum(['persistent', 'temporary']).optional(),
  profileName: z.string().min(1).max(64).optional(),
  startPolicy: z
    .enum(['require-running', 'start-if-needed'])
    .optional()
    .describe('Required for a device. A virtual machine takes no profile and no start-if-needed: a step starts it.')
})
const listener = machine.extend({
  workflowRevision,
  workflowId: z.uuid(),
  secretChanges: z
    .record(z.string().max(64), z.string().min(1).max(4096).nullable())
    .meta({ writeOnly: true })
    .optional(),
  values: z.record(z.string().max(64), z.string().max(4096)).optional(),
  mappings: z.record(z.string().max(64), z.string().max(512))
})
// Answers drop what they do not list, so a field that the orchestrator adds does not fail a request that already worked.
const listenerView = z.object({
  ...listener.omit({ secretChanges: true, workflowRevision: true }).shape,
  target: workflowTargetSchema.optional().describe('Left out when the workflow runs without a machine.'),
  targetDeviceId: z
    .string()
    .optional()
    .describe('The UUID of a virtual machine, which its target tells apart by host. Left out without a machine.'),
  startPolicy: z.enum(['require-running', 'start-if-needed']),
  id: z.string(),
  revision: z.int().positive(),
  configuredSecrets: z.array(z.string()),
  needsReview: z
    .boolean()
    .optional()
    .describe('The workflow changed after the listener was saved. It does not run until the listener is saved again.')
})
const webhookName = z.strictObject({ name: z.string().trim().min(1).max(100) })
const deliverySettings = z.strictObject({
  allowedMethods: z.array(z.enum(webhookMethods)).min(1).max(webhookMethods.length),
  expiresAt: z.iso.datetime({ offset: true }).nullable()
})
const endpoint = z.object({
  ...deliverySettings.shape,
  id: z.string(),
  name: z.string(),
  enabled: z.boolean(),
  listeners: z.array(listenerView)
})
const issued = z.object({
  endpoint,
  capability: z.string().describe('Append this secret credential to /hooks/ to form the delivery URL.')
})
const deliveriesQuery = z.object({
  limit: z.coerce.number().int().min(1).max(100).optional().describe('Only so many of them, the latest first.')
})
const delivery = z.object({
  id: z.string(),
  createdAt: z.string(),
  outcomes: z.array(
    z.object({
      listenerId: z.string(),
      workflowId: z.string(),
      status: z.enum(['queued', 'target_busy', 'invalid_inputs', 'workflow_changed', 'unavailable']),
      runId: z.string().optional()
    })
  )
})
const shortcutView = z.object({
  ...workflowShortcutInput.shape,
  id: z.string(),
  revision: z.number(),
  workflowName: z.string(),
  targetName: z.string(),
  schemaVersion: z.literal(1),
  createdAt: z.string(),
  updatedAt: z.string(),
  changedByAssistant: z
    .literal(true)
    .optional()
    .describe('An AI assistant changed it last, so its runs keep to the rules for assistants.')
})
const webhooks = resource('webhooks:read', 'webhooks:write')
const workflows = resource('workflows:read', 'workflows:write')

export const integrationOperations = [
  webhooks.get(
    '/webhooks',
    'List webhook endpoints and listeners',
    {
      assistant: {
        rule: 'workflow.read',
        name: 'webhook.list',
        short: [
          'id',
          'name',
          'enabled',
          'expiresAt',
          'listeners.id',
          'listeners.revision',
          'listeners.workflowId',
          'listeners.target',
          'listeners.needsReview'
        ]
      },
      response: z.array(endpoint)
    },
    async () => actionData(listWebhooksAction())
  ),
  webhooks.post(
    '/webhooks',
    'Create a webhook endpoint',
    {
      assistant: {
        rule: 'workflow.triggers',
        name: 'webhook.create',
        workflow: { not: 'answers-a-secret' },
        secret: true
      },
      response: issued,
      body: webhookName.extend(deliverySettings.partial().shape),
      status: 201
    },
    async (_, body) => actionData(createWebhookAction(body))
  ),
  webhooks.patch(
    '/webhooks/{id}/name',
    'Rename a webhook',
    { assistant: { rule: 'workflow.triggers', name: 'webhook.rename' }, response: endpoint, body: webhookName },
    async ({ params }, body) => actionData(renameWebhookAction({ id: params.id, name: body.name }))
  ),
  webhooks.patch(
    '/webhooks/{id}/settings',
    'Set allowed HTTP methods and expiration',
    {
      assistant: { rule: 'workflow.triggers', name: 'webhook.updateSettings' },
      response: endpoint,
      body: deliverySettings.partial().refine(value => Object.keys(value).length > 0),
      scopeNote: machineScopeNote
    },
    async ({ params }, body) => actionData(updateWebhookSettingsAction({ id: params.id, settings: body }))
  ),
  webhooks.patch(
    '/webhooks/{id}',
    'Enable or disable deliveries',
    {
      assistant: { rule: 'workflow.triggers', name: 'webhook.setEnabled' },
      response: endpoint,
      body: z.strictObject({ enabled: z.boolean() }),
      scopeNote: machineScopeNote
    },
    async ({ params }, body) => actionData(setWebhookEnabledAction({ id: params.id, enabled: body.enabled }))
  ),
  webhooks.post(
    '/webhooks/{id}/rotate',
    'Replace the webhook URL',
    {
      assistant: {
        rule: 'workflow.triggers',
        name: 'webhook.replaceUrl',
        workflow: { not: 'answers-a-secret' },
        losesData: true,
        secret: true
      },
      response: issued,
      scopeNote: machineScopeNote
    },
    async ({ params }) => actionData(rotateWebhookAction(params.id))
  ),
  webhooks.delete(
    '/webhooks/{id}',
    'Delete an endpoint',
    {
      assistant: { rule: 'workflow.triggers', name: 'webhook.delete', losesData: true },
      response: z.object({ id: z.string() })
    },
    async ({ params }) => actionData(deleteWebhookAction(params.id))
  ),
  webhooks.post(
    '/webhooks/{id}/listeners',
    'Subscribe a workflow and target',
    {
      assistant: {
        rule: 'workflow.triggers',
        name: 'webhook.addListener',
        workflow: { done: 'at-once', creates: null, rare: true }
      },
      response: endpoint,
      body: listener.refine(namesAtMostOneMachine),
      status: 201,
      scopeNote: machineScopeNote
    },
    async ({ params }, body) => {
      assertNoDeviceOptions(body.target, body)
      return actionData(addWebhookListenerAction({ id: params.id, listener: body }))
    }
  ),
  webhooks.patch(
    '/webhooks/{id}/listeners/{listenerId}',
    'Update the machine or the inputs of a listener and approve the current workflow revision',
    {
      assistant: { rule: 'workflow.triggers', name: 'webhook.updateListener', workflow: { rare: true } },
      response: endpoint,
      body: listener
        .omit({ workflowId: true })
        .partial()
        .extend({ revision: z.int().positive(), workflowRevision })
        .refine(namesAtMostOneMachine),
      scopeNote: machineScopeNote
    },
    async ({ params }, body) => {
      assertNoDeviceOptions(body.target, body)
      return actionData(updateWebhookListenerAction({ id: params.id, listenerId: params.listenerId, listener: body }))
    }
  ),
  webhooks.delete(
    '/webhooks/{id}/listeners/{listenerId}',
    'Remove a workflow listener',
    {
      assistant: {
        rule: 'workflow.triggers',
        name: 'webhook.removeListener',
        workflow: { rare: true },
        losesData: true
      },
      response: endpoint
    },
    async ({ params }) => actionData(removeWebhookListenerAction({ id: params.id, listenerId: params.listenerId }))
  ),
  webhooks.get(
    '/webhooks/{id}/deliveries',
    'Read recent delivery outcomes',
    {
      assistant: {
        rule: 'workflow.read',
        name: 'webhook.listDeliveries',
        short: ['createdAt', 'outcomes.status', 'outcomes.workflowId', 'outcomes.runId']
      },
      query: deliveriesQuery,
      response: z.array(delivery)
    },
    async ({ params, url }) => {
      const { limit } = parseRouteQuery(url, deliveriesQuery, 'Invalid number of deliveries.')
      return (await actionData(listWebhookDeliveriesAction(params.id))).slice(0, limit)
    }
  ),
  workflows.get(
    '/shortcuts',
    'List personal workflow shortcuts',
    {
      assistant: {
        rule: 'workflow.read',
        name: 'shortcut.list',
        short: ['id', 'revision', 'name', 'workflowName', 'targetName']
      },
      response: z.array(shortcutView),
      scopeNote: machineScopeNote
    },
    async () => readWorkflowShortcuts()
  ),
  workflows.post(
    '/shortcuts',
    'Create a personal workflow shortcut',
    {
      assistant: {
        rule: 'workflow.triggers',
        name: 'shortcut.create',
        workflow: { done: 'at-once', creates: { output: 'shortcut', undo: null, kind: 'shortcut' } }
      },
      response: shortcutView,
      body: workflowShortcutInput,
      status: 201,
      scopeNote: machineScopeNote
    },
    async (_, body) => actionData(saveShortcutAction(body))
  ),
  workflows.patch(
    '/shortcuts/{id}',
    'Replace shortcut settings',
    {
      assistant: { rule: 'workflow.triggers', name: 'shortcut.update', workflow: { rare: true } },
      response: shortcutView,
      body: z.strictObject({ revision: z.int().positive(), settings: workflowShortcutInput }),
      scopeNote: machineScopeNote
    },
    async ({ params }, body) =>
      actionData(saveShortcutAction(body.settings, { id: params.id, revision: body.revision }))
  ),
  workflows.delete(
    '/shortcuts/{id}',
    'Delete a shortcut at its current revision',
    {
      assistant: { rule: 'workflow.triggers', name: 'shortcut.delete', losesData: true },
      response: z.null(),
      body: z.strictObject({ revision: z.int().positive() })
    },
    async ({ params }, body) => actionData(deleteWorkflowShortcutAction(params.id, body.revision))
  )
]
