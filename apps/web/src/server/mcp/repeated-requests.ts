import { createHash } from 'node:crypto'
import 'server-only'
import { PublicActionError } from '@/server/errors/public-action-error'
import { OrchestratorRequestError } from '@/server/orchestrator/request'

const keptForMs = 24 * 60 * 60_000
const mostKept = 1_000

type Kept = { request: string; answer: Promise<unknown>; at: number }

/** By token and key. A restart forgets them, which an assistant is told nothing about: the window is a lost answer. */
const kept = new Map<string, Kept>()

const forgetOld = (now: number) => {
  for (const [id, { at }] of kept) {
    // In the order in which they came, so the first that is young enough ends it.
    if (now - at < keptForMs && kept.size < mostKept) return
    kept.delete(id)
  }
}

/** In place of an answer with a secret, which is given once. */
const alreadyGiven = {
  done: true,
  note: 'This was done before. Its answer held a secret, which is not kept. Use a new key to do it again.'
}

/** Refused before anything changed, so that the same key may be used again. */
const wasRefused = (error: unknown) => {
  const status =
    error instanceof PublicActionError || error instanceof OrchestratorRequestError ? error.status : undefined
  return status !== undefined && status >= 400 && status < 500
}

/**
 * Runs a change once for its key. The same request with the same key gets the first answer, also while that is still on
 * its way, so that an assistant that lost an answer can ask again without creating a second machine. An answer with a
 * secret is not given twice.
 */
export const onceForKey = async <T>(
  { tokenId, key, request, secret = false }: { tokenId: string; key: string; request: unknown; secret?: boolean },
  run: () => Promise<T>
): Promise<T> => {
  const now = Date.now()
  forgetOld(now)
  const id = `${tokenId}:${key}`
  const digest = createHash('sha256').update(JSON.stringify(request)).digest('hex')
  const first = kept.get(id)
  if (first) {
    if (first.request !== digest)
      throw new PublicActionError('This key belongs to another request. Use a new one.', {
        code: 'conflict',
        status: 409
      })
    return first.answer as Promise<T>
  }
  const answer = run()
  kept.set(id, { request: digest, answer, at: now })
  try {
    const given = await answer
    if (secret) kept.set(id, { request: digest, answer: Promise.resolve(alreadyGiven), at: now })
    return given
  } catch (error) {
    if (wasRefused(error)) kept.delete(id)
    throw error
  }
}
