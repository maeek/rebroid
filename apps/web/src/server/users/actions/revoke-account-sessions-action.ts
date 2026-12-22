'use server'

import { z } from 'zod'
import { runBulk } from '@/server/actions/run-bulk'
import { runSafeAction } from '@/server/actions/safe-action'
import { recordAuditEvent } from '@/server/audit/events'
import { revokeAccountSessions } from '@/server/auth/account-sessions'
import { getCurrentSessionIdentity, getCurrentUser, requireAdmin } from '@/server/auth/authorization'
import { PublicActionError } from '@/server/errors/public-action-error'
import { logger } from '@/server/observability/logger'
import { revokeViewerSessionsForUsers } from '@/server/users/revoke-viewer-sessions'

const inputSchema = z.object({
  userId: z.string().min(1).max(200).optional(),
  sessionId: z.uuid().nullable()
})

const messages = { fallbackMessage: 'Could not sign out sessions.', logLabel: 'revokeAccountSessionsAction failed' }

const endSessions = async (input: z.input<typeof inputSchema>) => {
  const parsed = inputSchema.safeParse(input)
  if (!parsed.success) {
    throw new PublicActionError('Invalid session selection.', {
      messageKey: 'errors.auth.invalidSessionSelection',
      code: 'validation',
      status: 400
    })
  }
  const { userId, sessionId } = parsed.data
  const actor = userId ? await requireAdmin() : await getCurrentUser()
  const identity = await getCurrentSessionIdentity()
  const target = userId ?? actor.id
  const count = revokeAccountSessions(identity, target, sessionId)
  if (count) {
    recordAuditEvent({
      actorUserId: actor.id,
      actorLabel: actor.name,
      category: 'auth',
      action: 'auth.sessions.revoke',
      resourceType: 'user',
      resourceId: target,
      details: { count, scope: sessionId ? 'one' : 'all' }
    })
  }
  return { count, target }
}

/**
 * Closes the live streams of the account, whose tabs ask for a new token at once: the ended sessions are refused and
 * the others go on. A failure is only logged, since a stream without a renewal ends within a minute.
 */
const closeLiveStreams = async (userId: string) => {
  try {
    await revokeViewerSessionsForUsers([userId], AbortSignal.timeout(5_000), 'events')
  } catch (error) {
    logger.warn('auth.sessions.live_streams_open', {
      errorName: error instanceof Error ? error.name : 'UnknownError'
    })
  }
}

export const revokeAccountSessionsAction = async (input: z.input<typeof inputSchema>) =>
  runSafeAction(async () => {
    const { count, target } = await endSessions(input)
    if (count) await closeLiveStreams(target)
    return count
  }, messages)

/** Ends the chosen sessions of the signed-in user, or of `userId` for an administrator. */
export const revokeSelectedAccountSessionsAction = async (sessionIds: string[], userId?: string) => {
  let ended: string | undefined
  const result = await runBulk(sessionIds, sessionId =>
    runSafeAction(async () => {
      const { count, target } = await endSessions({ userId, sessionId })
      if (count) ended = target
      return count
    }, messages)
  )
  if (ended) await closeLiveStreams(ended)
  return result
}
