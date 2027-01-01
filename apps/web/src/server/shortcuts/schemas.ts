import {
  containerTargetSchema,
  containerWorkspaceTargetSchema,
  virtualMachineTargetSchema
} from '@rebroid/core/automation/targets'
import {
  isWorkflowInputKey,
  maxWorkflowInputs,
  maxWorkflowInputValueLength
} from '@rebroid/core/automation/workflow-inputs'
import 'server-only'
import { z } from 'zod'
import type {
  MachineShortcutInput,
  ReviewedShortcutInputs,
  ShortcutIdentity,
  ShortcutScope,
  WorkflowShortcutInput
} from '@/shared/contracts/workflow-shortcut'

const resourceId = z.string().min(1).max(120).regex(/^\S+$/)
const label = (limit: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(limit)
    .regex(/^[^\p{Cc}]+$/u)
const profile = z.discriminatedUnion('binding', [
  z.strictObject({ binding: z.literal('current') }),
  z.strictObject({
    binding: z.literal('pinned'),
    profileMode: z.enum(['persistent', 'temporary']),
    profileName: label(64)
  })
])

const inputValues = z
  .record(z.string().refine(isWorkflowInputKey), z.string().min(1).max(maxWorkflowInputValueLength))
  .refine(values => Object.keys(values).length <= maxWorkflowInputs)

export const reviewedShortcutInputs = z.strictObject({
  inputRevision: z.int().nonnegative(),
  attachmentId: resourceId.optional(),
  values: inputValues
}) satisfies z.ZodType<ReviewedShortcutInputs>

export const workflowShortcutInput = z.strictObject({
  name: label(60),
  automationId: resourceId,
  presentation: z.enum(['stay-here', 'open-viewer-on-success']),
  inputSettings: z
    .strictObject({
      revision: z.int().nonnegative(),
      textValues: inputValues,
      askBeforeRun: z.boolean()
    })
    .optional(),
  target: z.discriminatedUnion('kind', [
    z.strictObject({
      kind: z.literal('managed'),
      targetDeviceId: resourceId,
      startPolicy: z.enum(['require-running', 'start-if-needed']),
      profile
    }),
    z.strictObject({ kind: z.literal('external'), targetDeviceId: resourceId }),
    virtualMachineTargetSchema,
    containerWorkspaceTargetSchema,
    // The id says which container was picked. It is compared once, and the shortcut keeps the name.
    containerTargetSchema,
    z.strictObject({ kind: z.literal('none') })
  ])
}) satisfies z.ZodType<WorkflowShortcutInput>

export const shortcutScope = z.enum(['all', 'managed', 'external']) satisfies z.ZodType<ShortcutScope>
export const shortcutIdentity = z.strictObject({
  id: z.uuid(),
  revision: z.int().positive()
}) satisfies z.ZodType<ShortcutIdentity>

export const machineShortcutInput = z.strictObject({
  kind: z.literal('device'),
  name: label(60),
  target: z.discriminatedUnion('kind', [
    z.strictObject({ kind: z.enum(['managed', 'external']), targetDeviceId: resourceId }),
    virtualMachineTargetSchema,
    z.strictObject({ kind: z.enum(['container-workspace', 'remote-desktop']), id: z.uuid() })
  ])
}) satisfies z.ZodType<MachineShortcutInput>
