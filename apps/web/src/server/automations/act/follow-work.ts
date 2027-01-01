import { setTimeout as wait } from 'node:timers/promises'
import 'server-only'
import { actionByName } from '@/server/public-api/named-actions'
import { executeAction } from '@/server/public-api/run-operation'
import type { Working } from './act-stream'
import type { OperationActor } from '@/server/auth/operation-actor'
import type { Follow } from '@/server/public-api/operation'

const firstPauseMs = 1_000
const longestPauseMs = 5_000
/** As long as a step can take at most. */
const longestWorkMs = 60 * 60_000
/** A restart of the orchestrator takes less than this, and the work goes on meanwhile. */
const mostLostAnswers = 30

const statusOf = (error: unknown) =>
  typeof error === 'object' && error !== null && 'status' in error ? error.status : undefined

const isLostAnswer = (error: unknown) => {
  const status = statusOf(error)
  return typeof status === 'number' && status >= 500
}

/** How the work ended, as far as anybody can tell. `read` is what the last reading answered. */
export type FollowedWork =
  { end: 'done'; read: unknown } | { end: 'failed'; reason: string } | { end: 'unknown'; reason: string }

/**
 * Reads how work goes until it is over. The reading belongs to the change that started it, so it needs no more than the
 * change did, and a lost answer is no reason to give up.
 */
export const followWork = async (
  done: Follow,
  params: Readonly<Record<string, string>>,
  actor: OperationActor,
  { say, left }: { say: (now: Working) => void; left: AbortSignal }
): Promise<FollowedWork> => {
  const reader = actionByName.get(done.read)
  if (!reader) throw new Error(`There is no action ${done.read}.`)
  const until = Date.now() + longestWorkMs
  let lost = 0
  for (let pause = firstPauseMs; Date.now() < until; pause = Math.min(pause * 1.5, longestPauseMs)) {
    if (left.aborted) return { end: 'unknown', reason: 'Nobody waited for the end of it.' }
    try {
      const read = await executeAction(reader, { params }, actor).catch((error: unknown) => {
        if (statusOf(error) === 404) return undefined
        throw error
      })
      lost = 0
      const { done: isDone, failed, progress } = done.state(read)
      if (failed !== undefined) return { end: 'failed', reason: failed }
      if (isDone) return { end: 'done', read }
      if (progress !== undefined) say({ progress })
    } catch (error) {
      if (!isLostAnswer(error) || ++lost > mostLostAnswers)
        return { end: 'unknown', reason: 'It was started, but Rebroid could not read how it ended.' }
    }
    await wait(pause, undefined, { signal: left }).catch(() => undefined)
  }
  return { end: 'unknown', reason: 'It was started, but was not done within an hour.' }
}
