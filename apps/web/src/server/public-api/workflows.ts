import { workflowMachineTypes } from '@rebroid/core/automation/machine-types'
import { workflowTargetSchema } from '@rebroid/core/automation/targets'
import {
  workflowInputKeyPatternField,
  workflowResourceInputSchema,
  workflowSecretChangeField
} from '@rebroid/core/contracts/automations'
import { z } from 'zod'
import { requireToken } from '@/server/auth/operation-actor'
import { PublicActionError } from '@/server/errors/public-action-error'
import { parseRouteQuery } from '@/server/http/route-input'
import { cronExpressionSchema, displayNameSchema } from '@/server/input-schemas'
import { assertAutomationPermission } from '@/server/orchestrator/automations/action-helpers'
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
import { validatePermittedWorkflowYaml } from '@/server/orchestrator/automations/definition-permissions'
import { searchWorkflowRunHistory } from '@/server/orchestrator/automations/run-history-search'
import { listPageOf, listPageQuery, searchFilter } from './list-page'
import { actionData, scopedMethod, resource } from './operation'
import {
  bearerOf,
  runInput,
  startSavedWorkflow,
  workflowInputs as inputs,
  workflowRevision as revision
} from './start-run'
import { assertNoDeviceOptions, namesAtMostOneMachine, oneMachineInput, machineScopeNote } from './target-input'
import type { AutomationRun } from '@/shared/contracts/automation'

const runStatus = z.enum(['queued', 'running', 'success', 'failed', 'canceled'])
/** As many runs as the history of a workflow is read for. */
const recentRuns = 50
const runsQuery = z.object({
  status: runStatus.optional().describe(`Only runs with this status, of the last ${recentRuns}.`),
  limit: z.coerce.number().int().min(1).max(recentRuns).default(recentRuns).describe('How many runs to list at most.')
})
const allRunsQuery = listPageQuery.extend({ status: runStatus.optional() })
const pageQuery = z.object({
  page: z.coerce.number().int().positive().optional(),
  pageSize: z.coerce.number().int().min(1).max(100).optional()
})
const schedulesQuery = pageQuery.extend({
  search: searchFilter('Part of the name.'),
  enabled: z.enum(['true', 'false']).optional()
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
type ListedRun = Pick<AutomationRun, 'id' | 'automationId' | 'status' | 'createdAt' | 'startedAt' | 'completedAt'>
const listedRun = ({ id, automationId, status, createdAt, startedAt, completedAt }: ListedRun) => ({
  id,
  workflowId: automationId,
  status,
  createdAt,
  startedAt,
  completedAt
})
const runResponse = z.strictObject({
  id: z.string(),
  workflowId: z.string(),
  status: runStatus,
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
  machineInputs: z
    .array(z.object({ key: z.string(), type: z.enum(workflowMachineTypes) }))
    .describe('What the workflow runs on. Empty when it runs without a machine.'),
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
    .optional(),
  resourceInputs: z
    .array(workflowResourceInputSchema)
    .optional()
    .describe('The objects to pick for each run. Each goes in `inputs`, as the JSON text of what names the object.')
})
const scheduleView = z.object({
  id: z.string(),
  name: z.string(),
  automationId: z.string(),
  target: workflowTargetSchema.optional().meta({
    description:
      'The machine of the schedule. A virtual machine is its host and its UUID, a container its name. Left out when the workflow runs without a machine.'
  }),
  targetDeviceId: z
    .string()
    .optional()
    .meta({ description: 'The id of the machine, without its kind and host. Left out without a machine.' }),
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
      assistant: {
        rule: 'workflow.read',
        name: 'workflow.listRuns',
        short: ['id', 'status', 'createdAt', 'completedAt']
      },
      query: runsQuery,
      response: z.array(runResponse.omit({ failureCode: true }))
    },
    async ({ actor, params, url }) => {
      assertAutomationPermission(actor, 'automations:run')
      const { status, limit } = parseRouteQuery(url, runsQuery, 'Invalid run filter.')
      const runs = await client.listRunHistory(actor.ownerUserId, params.id, recentRuns)
      const found = runs.filter(row => !status || row.status === status).slice(0, limit)
      return found.map(listedRun)
    }
  ),
  workflows.get(
    '/schedules/{id}',
    'Read a schedule and its input revision',
    {
      assistant: {
        rule: 'workflow.read',
        name: 'schedule.get',
        short: [
          'name',
          'automationId',
          'target',
          'enabled',
          'triggerConfig',
          'inputRevision',
          'profileMode',
          'profileName',
          'nextRunAt',
          'lastRunAt'
        ]
      },
      response: scheduleView
    },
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
      body: runInput.refine(namesAtMostOneMachine),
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
      return startSavedWorkflow(
        requireToken(actor),
        params.id,
        body,
        key === null ? null : { key, credential: bearerOf(request) }
      )
    }
  ),
  runsRead(
    '/runs',
    'List recent runs of all workflows',
    {
      assistant: {
        rule: 'workflow.read',
        name: 'workflow.listAllRuns',
        short: ['id', 'workflowId', 'status', 'createdAt', 'completedAt']
      },
      description: 'Newest first. `status` finds the failed ones.',
      query: allRunsQuery,
      // It names workflows that a token had to know before.
      besides: ['machines:control', 'workflows:read'],
      response: z.object(listPageOf(runResponse.omit({ failureCode: true })))
    },
    async ({ actor, url }) => {
      assertAutomationPermission(actor, 'automations:run')
      const query = parseRouteQuery(url, allRunsQuery, 'Invalid run filter or pagination.')
      const { items, ...page } = await searchWorkflowRunHistory(actor, undefined, query)
      return { ...page, items: items.map(listedRun) }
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
      assistant: {
        rule: 'workflow.read',
        name: 'schedule.list',
        short: ['id', 'name', 'enabled', 'automationId', 'target', 'triggerConfig.cronExpression', 'nextRunAt']
      },
      query: schedulesQuery,
      response: z.object({ items: z.array(scheduleView), total: z.number(), page: z.number(), pageSize: z.number() })
    },
    async ({ actor, url }) => {
      assertAutomationPermission(actor, 'automations:manage')
      const { search, ...page } = parseRouteQuery(url, schedulesQuery, 'Invalid schedule pagination.')
      return client.listTriggersGrid(actor.ownerUserId, { ...page, ...(search && { q: search }) })
    }
  ),
  workflows.post(
    '/schedules',
    'Schedule a workflow',
    {
      assistant: {
        rule: 'workflow.triggers',
        name: 'schedule.create',
        workflow: {
          done: 'at-once',
          creates: { output: 'schedule', undo: { uses: 'rebroid.schedule.delete', field: 'schedule', with: {} } }
        }
      },
      response: scheduleView,
      body: schedule.refine(namesAtMostOneMachine),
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
