import { containerTargetSchema, virtualMachineTargetSchema } from '@rebroid/core/automation/targets'
import {
  isWorkflowInputKey,
  maxWorkflowInputs,
  maxWorkflowInputValueLength
} from '@rebroid/core/automation/workflow-inputs'
import { z } from 'zod'
import type { RunnableAutomationOption } from './automation'
import type { Route } from 'next'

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
})
export type ReviewedShortcutInputs = z.infer<typeof reviewedShortcutInputs>
export interface ShortcutInputReview {
  workflow: RunnableAutomationOption
  values: Record<string, string>
  attachmentId?: string
}
export type ShortcutRunResult =
  | { review: ShortcutInputReview }
  | {
      runId: string
      viewerHref: Route | null
      /** The run of a virtual machine or a container, or null when the account may not open it. A device lists its own. */
      runHref?: Route | null
    }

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
    // The id says which container was picked. It is compared once, and the shortcut keeps the name.
    containerTargetSchema
  ])
})

export const shortcutScope = z.enum(['all', 'managed', 'external'])
export const shortcutIdentity = z.strictObject({ id: z.uuid(), revision: z.int().positive() })
export type ShortcutScope = z.infer<typeof shortcutScope>
export type WorkflowShortcutInput = z.infer<typeof workflowShortcutInput>
export type ShortcutIdentity = z.infer<typeof shortcutIdentity>

export interface WorkflowShortcut extends WorkflowShortcutInput, ShortcutIdentity {
  kind?: 'workflow'
  schemaVersion: 1
  createdAt: string
  updatedAt: string
  targetName: string
  workflowName: string
}

export const deviceShortcutInput = z.strictObject({
  kind: z.literal('device'),
  name: label(60),
  target: z.strictObject({ kind: z.enum(['managed', 'external']), targetDeviceId: resourceId })
})
export type DeviceShortcutInput = z.infer<typeof deviceShortcutInput>
export interface DeviceShortcut extends DeviceShortcutInput, ShortcutIdentity {
  schemaVersion: 1
  createdAt: string
  updatedAt: string
  targetName: string
}
export type SavedShortcut = WorkflowShortcut | DeviceShortcut
export type ShortcutDeviceOption = { kind: 'managed' | 'external'; id: string; name: string; description?: string }

export interface ShortcutOptions {
  canBrowseExternal: boolean
  workflows: RunnableAutomationOption[]
  targets: ShortcutDeviceOption[]
}
