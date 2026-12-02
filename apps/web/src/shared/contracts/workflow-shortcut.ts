import { z } from 'zod'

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

export const workflowShortcutInput = z.strictObject({
  name: label(60),
  automationId: resourceId,
  presentation: z.enum(['stay-here', 'open-viewer-on-success']),
  target: z.discriminatedUnion('kind', [
    z.strictObject({
      kind: z.literal('managed'),
      targetDeviceId: resourceId,
      startPolicy: z.enum(['require-running', 'start-if-needed']),
      profile
    }),
    z.strictObject({ kind: z.literal('external'), targetDeviceId: resourceId })
  ])
})

export const shortcutScope = z.enum(['all', 'managed', 'external'])
export const shortcutIdentity = z.strictObject({ id: z.uuid(), revision: z.int().positive() })
export type ShortcutScope = z.infer<typeof shortcutScope>
export type WorkflowShortcutInput = z.infer<typeof workflowShortcutInput>
export type ShortcutIdentity = z.infer<typeof shortcutIdentity>

export interface WorkflowShortcut extends WorkflowShortcutInput, ShortcutIdentity {
  schemaVersion: 1
  createdAt: string
  updatedAt: string
  targetName: string
  workflowName: string
}

export interface ShortcutOptions {
  workflows: { id: string; name: string }[]
  targets: { kind: 'managed' | 'external'; id: string; name: string }[]
}
