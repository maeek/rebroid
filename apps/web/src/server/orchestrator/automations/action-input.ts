import {
  containerTargetSchema,
  containerWorkspaceTargetSchema,
  virtualMachineTargetSchema
} from '@rebroid/core/automation/targets'
import { runAdHocAiSchema, suggestAdHocAiPromptsSchema } from '@rebroid/core/contracts/automation-ai'
import {
  attachmentIdField,
  runAutomationSchema,
  runAutomationStepSchema
} from '@rebroid/core/contracts/automation-runs'
import {
  createAutomationTriggerSchema,
  updateAutomationTriggerSchema
} from '@rebroid/core/contracts/automation-triggers'
import {
  aiModelSelectionFields,
  automationIdField,
  inputRevisionField,
  workflowInputValuesField,
  workflowSecretChangesField
} from '@rebroid/core/contracts/automations'
import 'server-only'
import { z } from 'zod'
import type {
  RunAutomationInput,
  RunAutomationStepInput,
  RunOnMachineInput,
  SaveAutomationTriggerInput
} from '@/shared/contracts/automation'

/** Secret input changes: a new value replaces the saved one and null clears it. */
export const workflowSecretChanges = workflowSecretChangesField

export const workflowRevision = inputRevisionField
export const workflowYaml = z.string().min(1).max(250_000)

/** A workflow, run, trigger or device identifier as the orchestrator stores it. */
export const automationId = automationIdField

/** The client adds the account of the session, so a request that names one is refused. */
const withoutOwner = { ownerUserId: true } as const

type TriggerTarget = Pick<SaveAutomationTriggerInput, 'target' | 'targetDeviceId'>
const oneTarget = { path: ['target'], message: 'Name one machine, as target or as targetDeviceId.' }

export const createTriggerInput = createAutomationTriggerSchema
  .omit(withoutOwner)
  .refine(({ target, targetDeviceId }: TriggerTarget) => Boolean(target) !== Boolean(targetDeviceId), oneTarget)

/** Omitted fields, including omitted schedule settings, keep their saved values. */
export const updateTriggerInput = updateAutomationTriggerSchema
  .omit(withoutOwner)
  .refine(({ target, targetDeviceId }: TriggerTarget) => !target || !targetDeviceId, oneTarget)

/** AI provider and model choices that a run or draft may name. */
export const aiModelSelection = aiModelSelectionFields

export const shortcutOnlyRunMessage = 'Run a saved shortcut from its shortcuts list.'

/** Large enough for any workflow the editor builds; the orchestrator validates it like a save. */
export const workflowDraftYaml = z.string().min(1).max(1_000_000)

/** A manual workflow run. Shortcut runs go through their own action, so a shortcut invocation is rejected. */
export const runWorkflowInput = runAutomationSchema.omit({ ...withoutOwner, target: true, draftYaml: true }).extend({
  targetDeviceId: automationId,
  shortcutInvocation: z.never().optional()
}) satisfies z.ZodType<RunAutomationInput>

/** Every field of a device run is unknown here, so a profile or a start option is refused by name. */
export const runOnMachineInput = z.strictObject({
  target: z.discriminatedUnion('kind', [
    virtualMachineTargetSchema,
    containerWorkspaceTargetSchema,
    containerTargetSchema
  ]),
  inputRevision: workflowRevision.optional(),
  inputs: workflowInputValuesField.optional()
}) satisfies z.ZodType<RunOnMachineInput>

export const runAdHocAiInput = runAdHocAiSchema.omit(withoutOwner)

const stepInput = runAutomationStepSchema.pick({ uses: true, with: true, timeoutMs: true })

/** One step on a device, or on the machine in `target`, which takes no attachment. */
export const runAutomationStepInput = z.union([
  stepInput.extend({ targetDeviceId: automationId, attachmentId: attachmentIdField.optional() }),
  stepInput.extend({
    target: z.discriminatedUnion('kind', [virtualMachineTargetSchema, containerWorkspaceTargetSchema])
  })
]) satisfies z.ZodType<RunAutomationStepInput>

export const suggestAdHocAiPromptsInput = suggestAdHocAiPromptsSchema.omit(withoutOwner)

/** The device whose ad-hoc AI runs an action reads or clears, and the verified connection for an external one. */
export const adHocRunTarget = z.object({ targetDeviceId: automationId, attachmentId: attachmentIdField.optional() })
