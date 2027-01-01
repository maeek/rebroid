import { workflowMachineTypes } from '@rebroid/core/automation/machine-types'
import { workflowTargetSchema } from '@rebroid/core/automation/targets'
import { workflowInputKeyPatternField, workflowSecretChangeField } from '@rebroid/core/contracts/automations'
import { z } from 'zod'
import { PublicActionError } from '@/server/errors/public-action-error'
import { parseRouteQuery } from '@/server/http/route-input'
import { cronExpressionSchema, displayNameSchema } from '@/server/input-schemas'
import {
  assertAutomationPermission,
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
import { actionData, scopedMethod, resource } from './operation'
import {
  bearerOf,
  runInput,
  startSavedWorkflow,
  workflowInputs as inputs,
  workflowRevision as revision
} from './start-run'
import {
  assertNoDeviceOptions,
  namesAtMostOneMachine,
  namesOneMachine,
  oneMachineInput,
  machineScopeNote
} from './target-input'
import type { AutomationRun } from '@/shared/contracts/automation'

const pageQuery = z.object({
  page: z.coerce.number().int().positive().optional(),
  pageSize: z.coerce.number().int().min(1).max(100).optional()
})
const yaml = z.strictObject({ yaml: z.string().min(1).max(250000) })
const secretChanges = z
  .record(workflowInputKeyPatternField, workflowSecretChangeField)
  .meta({ writeOnly: true })
  .optional()
const writeWorkflow = yaml.extend({ secretChanges, inputRevision: revision })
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
  ...oneMachineInput,
  enabled: z.boolean().optional(),
  profileMode: runInput.shape.profileMode,
  profileName: runInput.shape.profileName,
  triggerConfig: z.strictObject({
    inputs,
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
    { assistant: { rule: 'workflow.read' }, response: z.array(workflowOption) },
    async ({ actor }) => {
      assertAutomationPermission(actor, 'automations:run')
      return client.listRunnableOptions(actor.ownerUserId)
    }
  ),
  workflows.get(
    '/workflows/{id}',
    'Read a workflow and its YAML',
    {
      assistant: { rule: 'workflow.read' },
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
    {
      assistant: { rule: 'workflow.read' },
      response: z.object({ valid: z.boolean(), errors: z.array(z.string()) }),
      body: yaml,
      scopeNote: machineScopeNote
    },
    async ({ actor }, body) => {
      assertAutomationPermission(actor, 'automations:manage')
      return validatePermittedWorkflowYaml(actor, body.yaml)
    }
  ),
  workflows.post(
    '/workflows',
    'Create a workflow from YAML',
    {
      assistant: { rule: 'workflow.write' },
      response: receipt,
      body: writeWorkflow,
      status: 201,
      scopeNote: machineScopeNote
    },
    async (_, body) => {
      const { id } = await actionData(saveAutomationAction({ id: null, ...body }))
      return { id }
    }
  ),
  workflows.patch(
    '/workflows/{id}',
    'Replace workflow YAML and update saved inputs',
    { assistant: { rule: 'workflow.write' }, response: receipt, body: writeWorkflow, scopeNote: machineScopeNote },
    async ({ params }, body) => {
      await actionData(saveAutomationAction({ id: params.id, ...body }))
      return { id: params.id }
    }
  ),
  workflows.delete(
    '/workflows/{id}',
    'Delete a workflow',
    { assistant: { rule: 'workflow.delete', name: 'workflow.delete', losesData: true }, response: receipt },
    async ({ params }) => {
      await actionData(deleteAutomationAction(params.id))
      return { id: params.id }
    }
  ),
  runsRead(
    '/workflows/{id}/runs',
    'List recent runs for a workflow',
    {
      assistant: { rule: 'workflow.read', name: 'workflow.listRuns' },
      response: z.array(runResponse.omit({ failureCode: true }))
    },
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
    { assistant: { rule: 'workflow.read', name: 'schedule.get' }, response: scheduleView },
    async ({ actor, params }) => {
      assertAutomationPermission(actor, 'automations:manage')
      return client.getTrigger(actor.ownerUserId, params.id)
    }
  ),
  runsStart(
    '/workflows/{id}/runs',
    'Start a saved workflow',
    {
      assistant: { rule: 'workflow.run' },
      body: runInput.refine(namesOneMachine),
      response: receipt,
      status: 202,
      scopeNote: machineScopeNote
    },
    async ({ actor, params, request }, body) => {
      const key = request.headers.get('idempotency-key')
      if (key !== null && !/^[!-~]{1,128}$/.test(key))
        throw new PublicActionError('Use a printable idempotency key of 1–128 characters.', {
          code: 'validation',
          status: 400
        })
      return startSavedWorkflow(actor, params.id, body, key === null ? null : { key, credential: bearerOf(request) })
    }
  ),
  runsRead(
    '/runs/{id}',
    'Read run status',
    { assistant: { rule: 'workflow.read' }, response: runResponse },
    async ({ actor, params }) => {
      assertAutomationPermission(actor, 'automations:run')
      return runSummary(await client.getRun(actor.ownerUserId, params.id))
    }
  ),
  runsCancel(
    '/runs/{id}/cancel',
    'Cancel a workflow run',
    { assistant: { rule: 'workflow.run' }, response: runResponse },
    async ({ actor, params }) => {
      assertAutomationPermission(actor, 'automations:run')
      return runSummary(await client.cancelRun(actor.ownerUserId, params.id))
    }
  ),
  workflows.get(
    '/schedules',
    'List scheduled triggers',
    {
      assistant: { rule: 'workflow.read', name: 'schedule.list' },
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
    {
      assistant: { rule: 'workflow.triggers', name: 'schedule.create' },
      response: scheduleView,
      body: schedule.refine(namesOneMachine),
      status: 201,
      scopeNote: machineScopeNote
    },
    async (_, input) => {
      assertNoDeviceOptions(input.target, { ...input, startPolicy: input.triggerConfig.startPolicy })
      return actionData(createAutomationTriggerAction({ ...input, triggerType: 'schedule' }))
    }
  ),
  workflows.patch(
    '/schedules/{id}',
    'Update a scheduled trigger',
    {
      assistant: { rule: 'workflow.triggers', name: 'schedule.update' },
      response: scheduleView,
      body: schedule
        .partial()
        .extend({ triggerConfig: schedule.shape.triggerConfig.partial().optional() })
        .refine(namesAtMostOneMachine),
      scopeNote: machineScopeNote
    },
    async ({ params }, input) => {
      assertNoDeviceOptions(input.target, { ...input, startPolicy: input.triggerConfig?.startPolicy })
      return actionData(updateAutomationTriggerAction({ id: params.id, input }))
    }
  ),
  workflows.delete(
    '/schedules/{id}',
    'Delete a scheduled trigger',
    { assistant: { rule: 'workflow.triggers', name: 'schedule.delete', losesData: true }, response: scheduleView },
    async ({ params }) => actionData(deleteAutomationTriggerAction(params.id))
  )
]
