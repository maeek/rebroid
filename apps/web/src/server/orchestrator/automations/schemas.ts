import { workflowMachineTypes } from '@rebroid/core/automation/machine-types'
import { targetCapabilities } from '@rebroid/core/automation/target-capabilities'
import { workflowTargetSchema } from '@rebroid/core/automation/targets'
import { z } from 'zod'
import { contractObject, jsonObject } from '../response-schema'
import type {
  ApplicationWorkflowRun,
  ApplicationWorkflowRunPage,
  ApplicationWorkflowRunRow
} from '@/shared/contracts/application-workflow-history'
import type {
  AiPromptSuggestions,
  Automation,
  AutomationCommand,
  AutomationGridRow,
  AutomationOption,
  AutomationRun,
  AutomationRunEvent,
  AutomationRunEventPage,
  AutomationRunHistoryRow,
  AutomationsGridPage,
  AutomationStepResult,
  AutomationTrigger,
  AutomationTriggersGridPage,
  AutomationValidation,
  RunnableAutomationOption,
  WorkflowRunHistoryPage
} from '@/shared/contracts/automation'
import type { OrchestratorApiSchemas } from '@rebroid/orchestrator-contracts'

const lastStatusSchema = z.enum(['never_run', 'success', 'failed', 'canceled', 'running'])
const runStatusSchema = z.enum(['queued', 'running', 'success', 'failed', 'canceled'])
const runTriggerSchema = z.enum(['manual', 'api', 'schedule', 'webhook'])
const targetKindSchema = z.enum(['managed', 'external', 'virtual-machine', 'container'])
const machineInputsSchema = z.array(z.object({ key: z.string(), type: z.enum(workflowMachineTypes) })).min(1)
const runEventTypeSchema = z.enum([
  'run.queued',
  'run.preparing',
  'run.started',
  'run.completed',
  'run.failed',
  'run.canceled',
  'step.started',
  'step.completed',
  'step.failed',
  'step.progress',
  'vision.ocr.exchange',
  'ai.model.started',
  'ai.model.completed',
  'ai.plan.proposed',
  'ai.plan.updated',
  'ai.action.decided',
  'ai.perception.observed',
  'ai.perception.summary',
  'ai.user.message',
  'ai.message.completed',
  'ai.tool.started',
  'ai.tool.arguments',
  'ai.tool.completed',
  'ai.tool.failed',
  'ai.guardrail.triggered',
  'heartbeat'
])

export const automationCommandSchema = contractObject<AutomationCommand>()({
  uses: z.string(),
  label: z.string(),
  description: z.string(),
  requiredPermissions: z.array(z.string()),
  administratorOnly: z.boolean(),
  needs: z.array(z.enum(targetCapabilities)),
  inputSchema: jsonObject,
  outputs: z.array(jsonObject),
  editor: jsonObject
})

export const automationValidationSchema = contractObject<AutomationValidation>()({
  valid: z.boolean(),
  definition: jsonObject.nullable(),
  yaml: z.string().nullable(),
  errors: z.array(z.string())
})

export const automationOptionSchema = contractObject<AutomationOption>()({
  inputRevision: z.number().optional(),
  inputs: z.array(jsonObject).optional(),
  configuredSecrets: z.array(z.string()).optional(),
  id: z.string(),
  name: z.string(),
  machineInputs: machineInputsSchema,
  description: z.string().nullable(),
  tags: z.array(jsonObject),
  topLevelStepCount: z.number()
})

const automationGridRowSchema = contractObject<AutomationGridRow>()({
  machineInputs: machineInputsSchema,
  id: z.string(),
  ownerUserId: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  tags: z.array(jsonObject),
  lastRunAt: z.string().nullable(),
  lastRunId: z.string().nullable(),
  lastStatus: lastStatusSchema,
  lastError: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
  stepCount: z.number(),
  targetDeviceIds: z.array(z.string()),
  targetVirtualMachines: z.array(z.object({ hostId: z.string(), uuid: z.string() })),
  targetContainers: z.array(z.object({ name: z.string() }))
})

export const automationsGridPageSchema = contractObject<AutomationsGridPage>()({
  items: z.array(automationGridRowSchema),
  total: z.number(),
  page: z.number(),
  pageSize: z.number(),
  facets: jsonObject
})

export const runnableAutomationOptionSchema = contractObject<RunnableAutomationOption>()({
  inputRevision: z.number().optional(),
  inputs: z.array(jsonObject).optional(),
  configuredSecrets: z.array(z.string()).optional(),
  id: z.string(),
  name: z.string(),
  machineInputs: machineInputsSchema
})

export const automationSchema = contractObject<Automation>()({
  machineInputs: machineInputsSchema,
  id: z.string(),
  ownerUserId: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  tags: z.array(jsonObject),
  lastRunAt: z.string().nullable(),
  lastRunId: z.string().nullable().optional(),
  lastStatus: lastStatusSchema,
  lastError: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
  configuredSecrets: z.array(z.string()).optional(),
  inputRevision: z.number().optional(),
  definition: jsonObject,
  yaml: z.string()
})

const stepResultShape = {
  stepId: z.string(),
  uses: z.string(),
  parentStepId: z.string().nullable().optional(),
  path: z.string().optional(),
  status: z.enum(['success', 'failed', 'skipped']),
  startedAt: z.string(),
  completedAt: z.string(),
  output: jsonObject.nullable().optional(),
  error: z.string().nullable().optional()
}

const automationStepResultSchema = contractObject<AutomationStepResult>()(stepResultShape)

const applicationWorkflowStepResultSchema =
  contractObject<ApplicationWorkflowRun['stepResults'][number]>()(stepResultShape)

export const automationRunSchema = contractObject<AutomationRun>()({
  webhookEndpointId: z.string().optional(),
  id: z.string(),
  automationId: z.string(),
  automationTriggerId: z.string().nullable(),
  ownerUserId: z.string(),
  targetDeviceId: z.string(),
  targetKind: targetKindSchema,
  targetHostId: z.string().optional(),
  targetContainerId: z.string().optional(),
  targetAttachmentId: z.string().nullable().optional(),
  targetProfileMode: z.string().nullable(),
  targetProfileName: z.string().nullable(),
  trigger: runTriggerSchema,
  draft: z.boolean().optional(),
  status: runStatusSchema,
  startedAt: z.string().nullable(),
  completedAt: z.string().nullable(),
  stepResults: z.array(automationStepResultSchema),
  error: z.string().nullable(),
  createdAt: z.string(),
  failureRequestId: z.string().optional(),
  failureCode: z.string().optional(),
  updatedAt: z.string()
})

export const automationRunHistoryRowSchema = contractObject<AutomationRunHistoryRow>()({
  id: z.string(),
  automationId: z.string(),
  targetDeviceId: z.string(),
  targetKind: targetKindSchema,
  targetHostId: z.string().optional(),
  targetContainerId: z.string().optional(),
  targetProfileMode: z.string().nullable(),
  targetProfileName: z.string().nullable(),
  trigger: runTriggerSchema,
  draft: z.boolean().optional(),
  status: runStatusSchema,
  startedAt: z.string().nullable(),
  completedAt: z.string().nullable(),
  error: z.string().nullable(),
  createdAt: z.string(),
  stepCount: z.number(),
  completedSteps: z.number(),
  failedSteps: z.number()
})

export const workflowRunHistoryPageSchema = contractObject<WorkflowRunHistoryPage>()({
  items: z.array(automationRunHistoryRowSchema),
  total: z.number(),
  page: z.number(),
  pageSize: z.number(),
  nextCursor: z.string().nullable()
})

export const automationRunEventSchema = contractObject<AutomationRunEvent>()({
  id: z.string(),
  runId: z.string(),
  ownerUserId: z.string(),
  sequence: z.number(),
  type: runEventTypeSchema,
  stepId: z.string().nullable(),
  parentStepId: z.string().nullable(),
  message: z.string(),
  data: jsonObject,
  createdAt: z.string()
})

export const automationRunEventPageSchema = contractObject<AutomationRunEventPage>()({
  events: z.array(automationRunEventSchema),
  nextAfter: z.number().nullable()
})

export const aiPromptSuggestionsSchema = contractObject<AiPromptSuggestions>()({
  suggestions: z.array(jsonObject)
})

export const adHocAiRunHistorySchema = contractObject<{ run: AutomationRun; events: AutomationRunEvent[] }>()({
  run: automationRunSchema,
  events: z.array(automationRunEventSchema)
})

export const activeAutomationRunSchema = contractObject<OrchestratorApiSchemas['ActiveAutomationRunDto']>()({
  id: z.string(),
  automationId: z.string(),
  targetDeviceId: z.string(),
  targetKind: targetKindSchema,
  targetHostId: z.string().optional(),
  targetContainerId: z.string().optional(),
  status: z.enum(['queued', 'running']),
  createdAt: z.string(),
  workflowName: z.string().nullable()
})

export const automationTriggerSchema = contractObject<AutomationTrigger>()({
  configuredSecrets: z.array(z.string()).optional(),
  inputRevision: z.number().optional(),
  id: z.string(),
  ownerUserId: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  automationId: z.string(),
  targetDeviceId: z.string(),
  target: workflowTargetSchema,
  profileMode: z.string().nullable(),
  profileName: z.string().nullable(),
  enabled: z.boolean(),
  tags: z.array(jsonObject),
  triggerType: z.literal('schedule'),
  triggerConfig: jsonObject,
  lastRunAt: z.string().nullable(),
  lastRunId: z.string().nullable().optional(),
  lastSkippedAt: z.string().optional(),
  nextRunAt: z.string().nullable(),
  lastStatus: lastStatusSchema,
  lastError: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string()
})

export const automationTriggersGridPageSchema = contractObject<AutomationTriggersGridPage>()({
  items: z.array(automationTriggerSchema),
  total: z.number(),
  page: z.number(),
  pageSize: z.number(),
  facets: jsonObject
})

const applicationWorkflowRunRowSchema = contractObject<ApplicationWorkflowRunRow>()({
  id: z.string(),
  automationId: z.string(),
  trigger: runTriggerSchema,
  draft: z.boolean().optional(),
  status: runStatusSchema,
  startedAt: z.string().nullable(),
  completedAt: z.string().nullable(),
  createdAt: z.string(),
  automationName: z.string().nullable()
})

export const applicationWorkflowRunPageSchema = contractObject<ApplicationWorkflowRunPage>()({
  items: z.array(applicationWorkflowRunRowSchema),
  total: z.number(),
  pageSize: z.number()
})

export const applicationWorkflowRunSchema = contractObject<ApplicationWorkflowRun>()({
  webhookEndpointId: z.string().optional(),
  id: z.string(),
  automationId: z.string(),
  automationTriggerId: z.string().nullable(),
  ownerUserId: z.string(),
  targetDeviceId: z.string(),
  targetKind: targetKindSchema,
  targetHostId: z.string().optional(),
  targetContainerId: z.string().optional(),
  targetAttachmentId: z.string().nullable().optional(),
  targetProfileMode: z.string().nullable(),
  targetProfileName: z.string().nullable(),
  trigger: runTriggerSchema,
  draft: z.boolean().optional(),
  status: runStatusSchema,
  startedAt: z.string().nullable(),
  completedAt: z.string().nullable(),
  stepResults: z.array(applicationWorkflowStepResultSchema),
  error: z.string().nullable(),
  createdAt: z.string(),
  failureRequestId: z.string().optional(),
  failureCode: z.string().optional(),
  updatedAt: z.string(),
  automationName: z.string().nullable()
})

export const apiRunReceiptSchema = contractObject<OrchestratorApiSchemas['ApiRunReceiptDto']>()({
  id: z.string()
})

export const clearedAdHocAiRunsSchema = contractObject<{ cleared: number }>()({ cleared: z.number() })
