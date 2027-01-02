import { assistantMarkSchema } from '@rebroid/core/access/assistant-mark'
import {
  containerTargetSchema,
  containerWorkspaceTargetSchema,
  virtualMachineTargetSchema
} from '@rebroid/core/automation/targets'
import 'server-only'
import { z } from 'zod'
import { internalOwnerUserId } from '@/server/http/internal-route'
import type { AutomationDefinition } from '@rebroid/core/automation/definition'

/**
 * What the orchestrator asks before a run and before its steps: a device by its id, or another machine as its target.
 * A run without a machine names neither.
 */
export const executionAuthorizationInput = z
  .object({
    ownerUserId: internalOwnerUserId,
    targetDeviceId: z.string().min(1).max(200).optional(),
    target: z
      .discriminatedUnion('kind', [virtualMachineTargetSchema, containerWorkspaceTargetSchema, containerTargetSchema])
      .optional(),
    webhook: z.literal(true).optional(),
    apiTokenId: z.uuid().optional(),
    /** The AI assistants that wrote the workflow, or what starts it. */
    assistant: assistantMarkSchema.optional(),
    attachmentId: z.uuid().optional(),
    command: z.string().max(120).optional(),
    definition: z.custom<AutomationDefinition>(value => Boolean(value && typeof value === 'object' && 'spec' in value)),
    profileMode: z.string().nullable().optional(),
    profileName: z.string().nullable().optional(),
    operation: z.enum(['attach', 'start', 'connect'])
  })
  .strict()
  .refine(({ targetDeviceId, target }) => targetDeviceId === undefined || target === undefined)
