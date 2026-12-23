import { createHash, createHmac } from 'node:crypto'
import { workflowMachineTypes } from '@rebroid/core/automation/machine-types'
import { workflowTargetSchema } from '@rebroid/core/automation/targets'
import { maxWorkflowInputValueLength, workflowInputKeyPattern } from '@rebroid/core/automation/workflow-inputs'
import { z } from 'zod'
import { PublicActionError } from '@/server/errors/public-action-error'
import { parseRouteQuery } from '@/server/http/route-input'
import {
  assertAutomationPermission,
  requireRunnableWorkflow,
  validatePermittedWorkflowYaml
} from '@/server/orchestrator/automations/action-helpers'
import {
  saveAutomationAction,
  deleteAutomationAction
} from '@/server/orchestrator/automations/automation-management-actions'
import {
  createAutomationTriggerAction,
  updateAutomationTriggerAction,
  deleteAutomationTriggerAction
} from '@/server/orchestrator/automations/automation-trigger-actions'
import { orchestratorAutomationsClient as client } from '@/server/orchestrator/automations/client'
import { apiRunReceiptSchema } from '@/server/orchestrator/automations/schemas'
import { jsonRequest } from '@/server/orchestrator/request'
import { cronExpressionSchema, displayNameSchema } from '@/shared/contracts/input-schemas'
import { actionData, scopedMethod, resource } from './operation'
import type { AutomationRun } from '@/shared/contracts/automation'

const pageQuery = z.object({
  page: z.coerce.number().int().positive().optional(),
  pageSize: z.coerce.number().int().min(1).max(100).optional()
})
const yaml = z.strictObject({ yaml: z.string().min(1).max(250000) })
const inputKey = z.string().regex(workflowInputKeyPattern)
const secretChanges = z
  .record(inputKey, z.string().min(1).max(maxWorkflowInputValueLength).nullable())
  .meta({ writeOnly: true })
  .optional()
const revision = z.int().nonnegative().optional()
const writeWorkflow = yaml.extend({ secretChanges, inputRevision: revision })
const runInput = z.strictObject({
  targetDeviceId: z.uuid(),
  attachmentId: z.uuid().optional(),
  profileMode: z.enum(['persistent', 'temporary']).optional(),
  profileName: z.string().min(1).max(64).optional(),
  startPolicy: z.enum(['require-running', 'start-if-needed']).optional(),
  useCurrentProfile: z.boolean().optional(),
  inputRevision: revision.describe('Send the revision from GET /workflows when supplying input values.'),
  inputs: z.record(inputKey, z.string().max(maxWorkflowInputValueLength)).optional()
})
const receipt = z.strictObject({ id: z.uuid() })
const runSummary = ({ id, automationId, status, createdAt, startedAt, completedAt, failureCode }: AutomationRun) => ({
  id,
  workflowId: automationId,
  status,
  createdAt,
  startedAt,
  completedAt,
  failureCode: failureCode ?? null
})
const runResponse = z.strictObject({
  id: z.string(),
  workflowId: z.string(),
  status: z.enum(['queued', 'running', 'success', 'failed', 'canceled']),
  createdAt: z.string(),
  startedAt: z.string().nullable(),
  completedAt: z.string().nullable(),
  failureCode: z.string().nullable()
})
const schedule = z.strictObject({
  inputRevision: revision.describe(
    'Send the current schedule revision when changing or clearing saved credentials, including when switching workflows.'
  ),
  secretChanges,
  name: displayNameSchema,
  automationId: z.uuid(),
  targetDeviceId: z.uuid(),
  enabled: z.boolean().optional(),
  profileMode: runInput.shape.profileMode,
  profileName: runInput.shape.profileName,
  triggerConfig: z.strictObject({
    inputs: z.record(inputKey, z.string().max(maxWorkflowInputValueLength)).optional(),
    cronExpression: cronExpressionSchema,
    startPolicy: runInput.shape.startPolicy
  })
})

const workflowOption = z.object({
  id: z.string(),
  name: z.string(),
  machineInputs: z.array(z.object({ key: z.string(), type: z.enum(workflowMachineTypes) })),
  inputRevision: z.int().nonnegative(),
  configuredSecrets: z.array(z.string()).optional(),
  inputs: z
    .array(
      z.object({
        key: z.string(),
        type: z.enum(['text', 'secret']),
        required: z.boolean().optional(),
        default: z.string().optional()
      })
    )
    .optional()
})
const scheduleView = z.object({
  id: z.string(),
  name: z.string(),
  automationId: z.string(),
  target: workflowTargetSchema.meta({
    description: 'The machine of the schedule. A virtual machine is its host and its UUID, a container its name.'
  }),
  targetDeviceId: z.string().meta({ description: 'The id of the machine, without its kind and host.' }),
  enabled: z.boolean(),
  triggerConfig: schedule.shape.triggerConfig,
  profileName: z.string().nullable(),
  profileMode: z.string().nullable(),
  configuredSecrets: z.array(z.string()).optional(),
  inputRevision: revision,
  nextRunAt: z.string().nullable(),
  lastRunAt: z.string().nullable()
})
const workflows = resource('workflows:read', 'workflows:write')
const runsRead = scopedMethod('GET', 'runs:read')
const runsStart = scopedMethod('POST', 'runs:start')
const runsCancel = scopedMethod('POST', 'runs:cancel')

export const workflowOperations = [
  workflows.get(
    '/workflows',
    'List runnable saved workflows',
    { response: z.array(workflowOption) },
    async ({ actor }) => {
      assertAutomationPermission(actor, 'automations:run')
      return client.listRunnableOptions(actor.ownerUserId)
    }
  ),
  workflows.get(
    '/workflows/{id}',
    'Read a workflow and its YAML',
    {
      response: z.object({
        id: z.string(),
        name: z.string(),
        description: z.string().nullable(),
        tags: z.array(z.object({ name: z.string(), color: z.string() })),
        machineInputs: workflowOption.shape.machineInputs,
        yaml: z.string(),
        definition: z.record(z.string(), z.unknown()),
        inputRevision: revision,
        configuredSecrets: z.array(z.string()).optional()
      })
    },
    async ({ actor, params }) => {
      assertAutomationPermission(actor, 'automations:manage')
      return client.get(actor.ownerUserId, params.id)
    }
  ),
  workflows.post(
    '/workflows/validate',
    'Validate workflow YAML',
    { response: z.object({ valid: z.boolean(), errors: z.array(z.string()) }), body: yaml },
    async ({ actor }, body) => {
      assertAutomationPermission(actor, 'automations:manage')
      return validatePermittedWorkflowYaml(actor, body.yaml)
    }
  ),
  workflows.post(
    '/workflows',
    'Create a workflow from YAML',
    { response: receipt, body: writeWorkflow, status: 201 },
    async (_, body) => {
      const { id } = await actionData(saveAutomationAction(null, body))
      return { id }
    }
  ),
  workflows.patch(
    '/workflows/{id}',
    'Replace workflow YAML and update saved inputs',
    { response: receipt, body: writeWorkflow },
    async ({ params }, body) => {
      await actionData(saveAutomationAction(params.id, body))
      return { id: params.id }
    }
  ),
  workflows.delete('/workflows/{id}', 'Delete a workflow', { response: receipt }, async ({ params }) => {
    await actionData(deleteAutomationAction(params.id))
    return { id: params.id }
  }),
  runsRead(
    '/workflows/{id}/runs',
    'List recent runs for a workflow',
    { response: z.array(runResponse.omit({ failureCode: true })) },
    async ({ actor, params }) => {
      assertAutomationPermission(actor, 'automations:run')
      return (await client.listRunHistory(actor.ownerUserId, params.id)).map(row => ({
        id: row.id,
        status: row.status,
        workflowId: row.automationId,
        createdAt: row.createdAt,
        startedAt: row.startedAt,
        completedAt: row.completedAt
      }))
    }
  ),
  workflows.get(
    '/schedules/{id}',
    'Read a schedule and its input revision',
    { response: scheduleView },
    async ({ actor, params }) => {
      assertAutomationPermission(actor, 'automations:manage')
      return client.getTrigger(actor.ownerUserId, params.id)
    }
  ),
  runsStart(
    '/workflows/{id}/runs',
    'Start a saved workflow',
    { body: runInput, response: receipt, status: 202 },
    async ({ actor, params, request }, input) => {
      assertAutomationPermission(actor, 'automations:run')
      await requireRunnableWorkflow(actor, params.id, input, { manualRun: true, unattended: true })
      const key = request.headers.get('idempotency-key')
      if (key !== null && !/^[!-~]{1,128}$/.test(key))
        throw new PublicActionError('Use a printable idempotency key of 1–128 characters.', {
          code: 'validation',
          status: 400
        })
      const canonicalInputs = Object.entries(input.inputs ?? {}).sort(([a], [b]) => (a < b ? -1 : Number(a > b)))
      const canonical = JSON.stringify([params.id, { ...input, inputs: canonicalInputs }])
      // The caller's high-entropy bearer keys this fingerprint so low-entropy secret inputs resist offline guessing.
      const replay =
        key === null
          ? {}
          : {
              deliveryKey: createHash('sha256').update(key).digest('hex'),
              requestDigest: createHmac('sha256', request.headers.get('authorization')!.split(/\s+/).at(-1)!)
                .update(canonical)
                .digest('hex')
            }
      return jsonRequest(
        `/automations/${params.id}/api-runs`,
        'POST',
        { ...input, ...replay, ownerUserId: actor.ownerUserId, apiTokenId: actor.tokenId },
        apiRunReceiptSchema
      )
    }
  ),
  runsRead('/runs/{id}', 'Read run status', { response: runResponse }, async ({ actor, params }) => {
    assertAutomationPermission(actor, 'automations:run')
    return runSummary(await client.getRun(actor.ownerUserId, params.id))
  }),
  runsCancel('/runs/{id}/cancel', 'Cancel a workflow run', { response: runResponse }, async ({ actor, params }) => {
    assertAutomationPermission(actor, 'automations:run')
    return runSummary(await client.cancelRun(actor.ownerUserId, params.id))
  }),
  workflows.get(
    '/schedules',
    'List scheduled triggers',
    {
      query: pageQuery,
      response: z.object({ items: z.array(scheduleView), total: z.number(), page: z.number(), pageSize: z.number() })
    },
    async ({ actor, url }) => {
      assertAutomationPermission(actor, 'automations:manage')
      const page = parseRouteQuery(url, pageQuery, 'Invalid schedule pagination.')
      return client.listTriggersGrid(actor.ownerUserId, page)
    }
  ),
  workflows.post(
    '/schedules',
    'Schedule a workflow',
    { response: scheduleView, body: schedule, status: 201 },
    async (_, input) => actionData(createAutomationTriggerAction({ ...input, triggerType: 'schedule' }))
  ),
  workflows.patch(
    '/schedules/{id}',
    'Update a scheduled trigger',
    {
      response: scheduleView,
      body: schedule.partial().extend({ triggerConfig: schedule.shape.triggerConfig.partial().optional() })
    },
    async ({ params }, input) => actionData(updateAutomationTriggerAction(params.id, input))
  ),
  workflows.delete('/schedules/{id}', 'Delete a scheduled trigger', { response: scheduleView }, async ({ params }) =>
    actionData(deleteAutomationTriggerAction(params.id))
  )
]
