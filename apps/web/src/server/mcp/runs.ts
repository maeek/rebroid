import { setTimeout as delay } from 'node:timers/promises'
import { adHocStepAutomationIdPrefix } from '@rebroid/core/contracts/automation-runs'
import 'server-only'
import { z } from 'zod'
import { PublicActionError } from '@/server/errors/public-action-error'
import { assertAutomationPermission } from '@/server/orchestrator/automations/action-helpers'
import { assertAssistantMay, assistantMay } from '@/server/orchestrator/automations/assistant-rules'
import { orchestratorAutomationsClient as client } from '@/server/orchestrator/automations/client'
import { hasEnded, runAnswer } from './run-answer'
import { defineTool, type ToolCall } from './tool'

/** Shorter than the time after which clients and proxies give up on an answer. */
const longestWaitMs = 25_000
const pauses = [250, 250, 500, 500, 1_000]

/** The run once it ended, or as it is when that takes too long. */
export const answerWhenEnded = async (runId: string, { actor, signal }: ToolCall, waitMs = longestWaitMs) => {
  const until = Date.now() + waitMs
  let run = await client.getRun(actor.ownerUserId, runId, signal)
  for (let asked = 0; !hasEnded(run); asked++) {
    const pause = pauses[Math.min(asked, pauses.length - 1)]
    if (Date.now() + pause > until) return runAnswer(run)
    await delay(pause, undefined, { signal })
    run = await client.getRun(actor.ownerUserId, runId, signal)
  }
  // A workflow of a person can end with a picture that assistants are not to see.
  if (!assistantMay(actor.scopes, 'screen.see')) return runAnswer(run)
  return runAnswer(run, await client.getRunPicture(actor.ownerUserId, runId, signal))
}

/** A token reads and stops what it did itself with look and act. Every other run needs the scope that the public API asks for. */
const assertMayReach = async ({ actor, signal }: ToolCall, id: string, scope: 'runs:read' | 'runs:cancel') => {
  assertAutomationPermission(actor, 'automations:run')
  const { automationId, apiTokenId } = await client.getRun(actor.ownerUserId, id, signal)
  if (automationId.startsWith(adHocStepAutomationIdPrefix) && apiTokenId === actor.tokenId) return
  if (actor.scopes.includes(scope))
    return assertAssistantMay(actor.scopes, scope === 'runs:read' ? 'workflow.read' : 'workflow.run')
  throw new PublicActionError(`This token needs the scope ${scope}.`, { code: 'forbidden', status: 403 })
}

const runId = z.uuid().describe('The id of the run.')

export const getRun = defineTool({
  name: 'get_run',
  title: 'Read a run',
  description:
    'Waits up to 25 seconds for a run to end and returns its step results and its last picture. Call it again while the run is still going.',
  input: z.strictObject({ runId }),
  hints: { readOnly: true },
  audit: ({ runId: id }) => ({ runId: id }),
  run: async ({ runId: id }, call) => {
    await assertMayReach(call, id, 'runs:read')
    return answerWhenEnded(id, call)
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
