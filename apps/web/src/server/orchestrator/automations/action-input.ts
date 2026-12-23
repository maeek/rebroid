import { AUTOMATION_AI_RUN_MAX_TIMEOUT_MS } from '@rebroid/core/automation/ai-run'
import {
  containerTargetSchema,
  virtualMachineTargetSchema,
  workflowTargetSchema
} from '@rebroid/core/automation/targets'
import {
  isWorkflowInputKey,
  maxWorkflowInputs,
  maxWorkflowInputValueLength
} from '@rebroid/core/automation/workflow-inputs'
import 'server-only'
import { z } from 'zod'
import { cronExpressionSchema, displayNameSchema } from '@/shared/contracts/input-schemas'
import type {
  RunAdHocAiAutomationInput,
  RunAutomationInput,
  RunAutomationStepInput,
  RunOnMachineInput,
  SaveAutomationTriggerInput,
  SuggestAdHocAiPromptsInput
} from '@/shared/contracts/automation'
import type { AutomationTag } from '@rebroid/core/automation/definition'

export const workflowInputKey = z.string().refine(isWorkflowInputKey)
const withinInputLimit = (values: Record<string, unknown>) => Object.keys(values).length <= maxWorkflowInputs

/** Plain workflow input values keyed by input name. */
export const workflowInputValues = z
  .record(workflowInputKey, z.string().max(maxWorkflowInputValueLength))
  .refine(withinInputLimit)

/** Secret input changes: a new value replaces the saved one and null clears it. */
export const workflowSecretChanges = z
  .record(workflowInputKey, z.string().min(1).max(maxWorkflowInputValueLength).nullable())
  .refine(withinInputLimit)

export const workflowRevision = z.int().nonnegative()
export const workflowYaml = z.string().min(1).max(250_000)

/** A workflow, run, trigger or device identifier as the orchestrator stores it. */
export const automationId = z.string().min(1).max(120)
const attachmentId = z.uuid()
export const profileMode = z.enum(['persistent', 'temporary'])
export const profileName = z.string().min(1).max(64)
export const startPolicy = z.enum(['require-running', 'start-if-needed'])

const automationTags = z
  .array(z.object({ name: z.string().min(1).max(80), color: z.string().min(1).max(32) }))
  .max(50) satisfies z.ZodType<AutomationTag[]>

const scheduleConfig = z.strictObject({
  inputs: workflowInputValues.optional(),
  cronExpression: cronExpressionSchema,
  startPolicy: startPolicy.optional()
})

const triggerInput = z.strictObject({
  inputRevision: workflowRevision.optional(),
  secretChanges: workflowSecretChanges.optional(),
  name: displayNameSchema,
  description: z.string().max(2000).nullable().optional(),
  automationId,
  target: workflowTargetSchema.optional(),
  targetDeviceId: automationId.optional(),
  profileMode: profileMode.nullable().optional(),
  profileName: profileName.nullable().optional(),
  enabled: z.boolean().optional(),
  tags: automationTags.optional(),
  triggerType: z.literal('schedule'),
  triggerConfig: scheduleConfig
})

type TriggerTarget = Pick<SaveAutomationTriggerInput, 'target' | 'targetDeviceId'>
const oneTarget = { path: ['target'], message: 'Name one machine, as target or as targetDeviceId.' }

export const createTriggerInput = triggerInput.refine(
  ({ target, targetDeviceId }: TriggerTarget) => Boolean(target) !== Boolean(targetDeviceId),
  oneTarget
) satisfies z.ZodType<SaveAutomationTriggerInput>

/** Omitted fields, including omitted schedule settings, keep their saved values. */
export const updateTriggerInput = triggerInput
  .omit({ triggerConfig: true })
  .partial()
  .extend({ triggerConfig: scheduleConfig.partial().optional() })
  .refine(({ target, targetDeviceId }: TriggerTarget) => !target || !targetDeviceId, oneTarget) satisfies z.ZodType<
  Partial<SaveAutomationTriggerInput>
>

/** AI provider and model choices that a run or draft may name. */
export const aiModelSelection = {
  providerId: z.string().max(80).optional(),
  modelId: z.string().max(120).optional(),
  visionProviderId: z.string().max(80).optional(),
  visionModelId: z.string().max(120).optional()
}

/** Earlier chat turns; the viewer sends the last 20 messages. */
const aiConversation = z
  .array(z.strictObject({ role: z.enum(['user', 'assistant']), content: z.string().min(1).max(50_000) }))
  .max(100)

const runTarget = {
  targetDeviceId: automationId,
  attachmentId: attachmentId.optional(),
  profileMode: profileMode.nullable().optional(),
  profileName: profileName.nullable().optional()
}

export const shortcutOnlyRunMessage = 'Run a saved shortcut from its shortcuts list.'

/** A manual workflow run. Shortcut runs go through their own action, so a shortcut invocation is rejected. */
/** Large enough for any workflow the editor builds; the orchestrator validates it like a save. */
export const workflowDraftYaml = z.string().min(1).max(1_000_000)

export const runWorkflowInput = z.strictObject({
  ...runTarget,
  inputRevision: workflowRevision.optional(),
  inputs: workflowInputValues.optional(),
  startPolicy: startPolicy.optional(),
  useCurrentProfile: z.boolean().optional(),
  shortcutInvocation: z.never().optional()
}) satisfies z.ZodType<RunAutomationInput>

/** Every field of a device run is unknown here, so a profile or a start option is refused by name. */
export const runOnMachineInput = z.strictObject({
  target: z.discriminatedUnion('kind', [virtualMachineTargetSchema, containerTargetSchema]),
  inputRevision: workflowRevision.optional(),
  inputs: workflowInputValues.optional()
}) satisfies z.ZodType<RunOnMachineInput>

const toolNames = z.array(z.string().max(120)).max(500)

export const runAdHocAiInput = z.strictObject({
  ...runTarget,
  ...aiModelSelection,
  startPolicy: startPolicy.optional(),
  prompt: z.string().min(1).max(12_000),
  conversation: aiConversation.optional(),
  clientMessageId: z.string().max(120).optional(),
  capabilities: toolNames.optional(),
  agentMode: z.enum(['adaptive', 'controller', 'planned']).optional(),
  rawShellPolicy: z.enum(['deny', 'allowlisted']).optional(),
  maxActions: z.int().min(1).max(100).optional(),
  timeoutMs: z.int().min(1000).max(AUTOMATION_AI_RUN_MAX_TIMEOUT_MS).optional()
}) satisfies z.ZodType<RunAdHocAiAutomationInput>

const stepInput = z.strictObject({
  uses: z
    .string()
    .max(120)
    .regex(/^[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)+$/i),
  with: z.record(z.string(), z.unknown()),
  timeoutMs: z.int().min(1000).max(300_000).optional()
})

/** One step on a device, or on a virtual machine in `target`, which takes no attachment. */
export const runAutomationStepInput = z.union([
  stepInput.extend({ targetDeviceId: automationId, attachmentId: attachmentId.optional() }),
  stepInput.extend({ target: virtualMachineTargetSchema })
]) satisfies z.ZodType<RunAutomationStepInput>

export const suggestAdHocAiPromptsInput = z.strictObject({
  ...runTarget,
  providerId: aiModelSelection.providerId,
  modelId: aiModelSelection.modelId,
  appName: z.string().min(1).max(200),
  currentPrompt: z.string().max(12_000).optional(),
  conversation: aiConversation.optional(),
  recentEvents: z
    .array(z.strictObject({ type: z.string().max(120), message: z.string().max(2000) }))
    .max(100)
    .optional(),
  allowedTools: toolNames.optional()
}) satisfies z.ZodType<SuggestAdHocAiPromptsInput>

/** The device whose ad-hoc AI runs an action reads or clears, and the verified connection for an external one. */
export const adHocRunTarget = z.object({ targetDeviceId: automationId, attachmentId: attachmentId.optional() })
