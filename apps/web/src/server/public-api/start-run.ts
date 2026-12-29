import { createHash, createHmac } from 'node:crypto'
import { apiRunReceiptSchema } from '@rebroid/core/contracts/automation-runs'
import { workflowInputKeyPatternField, workflowInputValueField } from '@rebroid/core/contracts/automations'
import 'server-only'
import { z } from 'zod'
import {
  assertAutomationPermission,
  assertDefinitionPermissions,
  assertMayViewTarget,
  requireRunnableWorkflow
} from '@/server/orchestrator/automations/action-helpers'
import { orchestratorAutomationsClient as client } from '@/server/orchestrator/automations/client'
import { machineRefusalError } from '@/server/orchestrator/automations/schedule-target'
import { assertMayUseKind } from '@/server/orchestrator/automations/target-permissions'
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

/** Checks a run on the machine as one by hand. The orchestrator then decides whether the machine is there. */
const assertMayRun = async (
  actor: ApiTokenActor,
  workflowId: string,
  { target, targetDeviceId = '', ...options }: RunInput
) => {
  if (!target || target.kind === 'device') {
    await requireRunnableWorkflow(
      actor,
      workflowId,
      { ...options, targetDeviceId },
      { manualRun: true, unattended: true }
    )
    return
  }
  assertMayUseKind(actor, target.kind)
  assertNoDeviceOptions(target, options)
  assertMayViewTarget(actor, target.kind)
  const { definition } = await client.get(actor.ownerUserId, workflowId)
  await assertDefinitionPermissions(actor, definition, target.kind)
}

/** The token of a request that `authenticateApiToken` let in. */
export const bearerOf = (request: Request) => request.headers.get('authorization')!.split(/\s+/).at(-1)!

/**
 * Starts a saved workflow for an API token. A second request with the same key answers with the first run, and is
 * refused when it asks for something else.
 */
export const startSavedWorkflow = async (
  actor: ApiTokenActor,
  workflowId: string,
  request: RunInput,
  repeat: { key: string; credential: string } | null
) => {
  assertAutomationPermission(actor, 'automations:run')
  const input = withDeviceId(request)
  await assertMayRun(actor, workflowId, input)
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
  return jsonRequest(
    `/automations/${workflowId}/api-runs`,
    'POST',
    { ...input, ...replay, ownerUserId: actor.ownerUserId, apiTokenId: actor.tokenId },
    apiRunReceiptSchema
  ).catch((error: unknown) => {
    throw machineRefusalError(error)
  })
}
