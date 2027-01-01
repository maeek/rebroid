import { setTimeout as delay } from 'node:timers/promises'
import { adHocStepAutomationIdPrefix, automationRunSchema } from '@rebroid/core/contracts/automation-runs'
import 'server-only'
import { z } from 'zod'
import { PublicActionError } from '@/server/errors/public-action-error'
import { assertAutomationPermission } from '@/server/orchestrator/automations/action-helpers'
import { assertAssistantMay, assistantMay } from '@/server/orchestrator/automations/assistant-rules'
import { orchestratorAutomationsClient as client } from '@/server/orchestrator/automations/client'
import { encodePathSegment } from '@/server/orchestrator/path-segment'
import { emptyRequest } from '@/server/orchestrator/request'
import { hasEnded, runAnswer, type Picture } from './run-answer'
import { countField, defineTool, detailField, idField, type ToolCall } from './tool'
import type { Detail } from './read-answer'
import type { AutomationRun } from '@/shared/contracts/automation'

/** Shorter than the time after which clients and proxies give up on an answer. */
const longestWaitMs = 25_000
const pauses = [250, 250, 500, 500, 1_000]

/** The run once it ended, or as it is when that takes too long. */
export const endOfRun = async (runId: string, { actor, signal }: ToolCall, waitMs = longestWaitMs) => {
  const until = Date.now() + waitMs
  let run = await client.getRun(actor.ownerUserId, runId, signal)
  for (let asked = 0; !hasEnded(run); asked++) {
    const pause = pauses[Math.min(asked, pauses.length - 1)]
    if (Date.now() + pause > until) return run
    await delay(pause, undefined, { signal })
    run = await client.getRun(actor.ownerUserId, runId, signal)
  }
  return run
}

/** As much as models take of one picture, in base64. */
const largestPicture = 5_000_000
const pictureUrl = /^data:(image\/(?:png|jpeg));base64,(.+)$/

/** The picture as the machine gave it. The run as others read it has none. */
const wholePicture = async ({ actor, signal }: ToolCall, runId: string): Promise<Picture | null> => {
  const path = `/automations/runs/${encodePathSegment(runId)}?${new URLSearchParams({ ownerUserId: actor.ownerUserId })}`
  const { stepResults } = await emptyRequest(path, automationRunSchema, { signal })
  const found = stepResults
    .toReversed()
    .flatMap(({ output }) => (typeof output?.dataUrl === 'string' ? [pictureUrl.exec(output.dataUrl)] : []))
    .find(match => match && match[2].length <= largestPicture)
  return found ? { mimeType: found[1], data: found[2] } : null
}

/** What is on a phone is large enough to read at this size, which costs about half as much as that for a desktop. */
const phoneMaxSide = 960

/**
 * The newest picture of a run, made small by the orchestrator, or as it was taken. A workflow of a person can end with
 * one that assistants are not to see.
 */
export const pictureOf = async (
  call: ToolCall,
  { id, targetKind }: Pick<AutomationRun, 'id' | 'targetKind'>,
  detail: Detail = 'short'
): Promise<Picture | null> => {
  const { actor, signal } = call
  if (!assistantMay(actor, 'screen.see')) return null
  if (detail === 'full')
    return (await wholePicture(call, id)) ?? (await client.getRunPicture(actor.ownerUserId, id, signal))
  const isPhone = targetKind === 'managed' || targetKind === 'external'
  return client.getRunPicture(actor.ownerUserId, id, signal, isPhone ? phoneMaxSide : undefined)
}

/** A token reads and stops what it did itself with look and act. Every other run needs the scope that the public API asks for. */
const assertMayReach = async ({ actor, signal }: ToolCall, id: string, scope: 'runs:read' | 'runs:cancel') => {
  assertAutomationPermission(actor, 'automations:run')
  const { automationId, apiTokenId } = await client.getRun(actor.ownerUserId, id, signal)
  if (automationId.startsWith(adHocStepAutomationIdPrefix) && apiTokenId === actor.tokenId) return
  if (actor.scopes.includes(scope))
    return assertAssistantMay(actor, scope === 'runs:read' ? 'workflow.read' : 'workflow.run')
  throw new PublicActionError(`This token needs the scope ${scope}.`, { code: 'forbidden', status: 403 })
}

const runId = idField

export const getRun = defineTool({
  name: 'get_run',
  title: 'Read a run',
  description:
    'Waits up to 25 seconds for a run to end and returns its results and last picture. Also for what an answer of act or run_workflow left out: with `step` and detail "full".',
  input: z.strictObject({
    runId,
    step: countField.optional().describe('Only this step, counted from 1, without the picture.'),
    detail: detailField
  }),
  hints: { readOnly: true },
  audit: ({ runId: id }) => ({ runId: id }),
  run: async ({ runId: id, step, detail }, call) => {
    await assertMayReach(call, id, 'runs:read')
    const run = await endOfRun(id, call)
    const picture = step === undefined && hasEnded(run) ? await pictureOf(call, run, detail) : null
    return runAnswer(run, picture, { detail, step })
  }
})

export const cancelRun = defineTool({
  name: 'cancel_run',
  title: 'Cancel a run',
  description: 'Stops a run. A step that is under way may still finish.',
  input: z.strictObject({ runId }),
  hints: { readOnly: false, idempotent: true },
  audit: ({ runId: id }) => ({ runId: id }),
  run: async ({ runId: id }, call) => {
    await assertMayReach(call, id, 'runs:cancel')
    return runAnswer(await client.cancelRun(call.actor.ownerUserId, id))
  }
})
