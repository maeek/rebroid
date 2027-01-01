import { createHash, createHmac } from 'node:crypto'
import { apiRunReceiptSchema } from '@rebroid/core/contracts/automation-runs'
import { workflowInputKeyPatternField, workflowInputValueField } from '@rebroid/core/contracts/automations'
import 'server-only'
import { z } from 'zod'
import { assertAutomationPermission } from '@/server/orchestrator/automations/action-helpers'
import { machineRefusalError } from '@/server/orchestrator/automations/run-refusal'
import { admitStart } from '@/server/orchestrator/automations/start-admission'
import { jsonRequest } from '@/server/orchestrator/request'
import { assertNoDeviceOptions, oneMachineInput } from './target-input'
import type { ApiTokenActor } from '@/server/auth/api-tokens'

export const workflowInputs = z.record(workflowInputKeyPatternField, workflowInputValueField).optional()
export const workflowRevision = z.int().nonnegative().optional()

export const runInput = z.strictObject({
  targetDeviceId: oneMachineInput.targetDeviceId,
  attachmentId: z.uuid().optional(),
  profileMode: z.enum(['persistent', 'temporary']).optional(),
  profileName: z.string().min(1).max(64).optional(),
  startPolicy: z.enum(['require-running', 'start-if-needed']).optional(),
  useCurrentProfile: z.boolean().optional(),
  inputRevision: workflowRevision.describe('Send the revision from GET /workflows when supplying input values.'),
  inputs: workflowInputs,
  target: oneMachineInput.target
})
type RunInput = z.output<typeof runInput>

/** A device named in `target` is the same request as one named by its id. */
const withDeviceId = ({ target, ...input }: RunInput): RunInput => {
  if (!target) return input
  return target.kind === 'device' ? { targetDeviceId: target.id, ...input } : { ...input, target }
}

/** The token of a request that `authenticateApiToken` let in. */
export const bearerOf = (request: Request) => request.headers.get('authorization')!.split(/\s+/).at(-1)!

/**
 * Starts a saved workflow for an API token. A second request with the same key answers with the first run, and is
 * refused when it asks for something else. An `assistant` does not name the connection of a connected device, so the one
 * found for it is no part of the request: it is another one after the device reconnected. Without a profile an assistant
 * keeps the one in use, since it cannot know that devices otherwise run with the one called `default`.
 */
export const startSavedWorkflow = async (
  actor: ApiTokenActor,
  workflowId: string,
  request: RunInput,
  repeat: { key: string; credential: string } | null,
  by: 'token' | 'assistant' = 'token'
) => {
  assertAutomationPermission(actor, 'automations:run')
  const input = withDeviceId(request)
  const { target: hosted, ...options } = input
  const target =
    hosted ?? (input.targetDeviceId === undefined ? null : { kind: 'device' as const, id: input.targetDeviceId })
  assertNoDeviceOptions(target, options)
  // The orchestrator then decides whether the machine is there.
  const { attachmentId, connected } = await admitStart(actor, { workflowId, target, device: options, by })
  const sortedInputs = Object.entries(input.inputs ?? {}).sort(([a], [b]) => (a < b ? -1 : Number(a > b)))
  const canonical = JSON.stringify([workflowId, { ...input, inputs: sortedInputs }])
  // The caller's high-entropy bearer keys this fingerprint so low-entropy secret inputs resist offline guessing.
  const replay =
    repeat === null
      ? {}
      : {
          deliveryKey: createHash('sha256').update(repeat.key).digest('hex'),
          requestDigest: createHmac('sha256', repeat.credential).update(canonical).digest('hex')
        }
  const keepsProfile =
    by === 'assistant' && target?.kind === 'device' && !connected && !input.profileMode && !input.profileName
  return jsonRequest(
    `/automations/${workflowId}/api-runs`,
    'POST',
    {
      ...input,
      ...(attachmentId && { attachmentId }),
      ...(keepsProfile && { useCurrentProfile: true }),
      ...replay,
      ownerUserId: actor.ownerUserId,
      apiTokenId: actor.tokenId
    },
    apiRunReceiptSchema
  ).catch((error: unknown) => {
    throw machineRefusalError(error)
  })
}
