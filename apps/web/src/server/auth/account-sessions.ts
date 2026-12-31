import { createHash, randomBytes } from 'node:crypto'
import 'server-only'
import { PublicActionError } from '@/server/errors/public-action-error'
import { readAccountPolicy } from '@/server/persistence/account-policy-repository'
import {
  deleteAccountSessionByToken,
  findActiveAccountSession,
  findActiveAccountSessionByToken,
  insertAccountSession,
  recordAccountSessionActivity,
  revokeActiveAccountSessions
} from '@/server/persistence/account-sessions-repository'
import { closeLiveStreams } from '@/server/users/close-live-streams'
import { describeAccountSessionDevice } from './account-session-device'
import type { AccountSessionIdentity } from './session-identity'

const tokenDigest = (token: string) => createHash('sha256').update(token).digest('hex')

/** Returns the new session and the token that opens it, or null when the account changed meanwhile. */
export const startAccountSession = (user: { id: string; sessionVersion: number }, userAgent: unknown) => {
  const policy = readAccountPolicy()
  // Only the browser keeps the token. A copy of the database opens no session.
  const token = randomBytes(32).toString('base64url')
  const started = insertAccountSession(
    tokenDigest(token),
    user.id,
    user.sessionVersion,
    describeAccountSessionDevice(userAgent),
    policy.sessionLifetimeDays * 86_400_000,
    policy.maxSessionsPerUser
  )
  if (!started) return null
  if (started.endedAnother) void closeLiveStreams(user.id)
  const identity = { userId: user.id, sessionVersion: user.sessionVersion, sessionId: started.id }
  return { identity, token }
}

/** The live session that a browser's token opens. Activity extends it to the full lifetime again. */
export const readAccountSession = (
  token: string | undefined,
  { recordActivity = false } = {}
): AccountSessionIdentity | null => {
  const active = token ? findActiveAccountSessionByToken(tokenDigest(token)) : undefined
  if (!active) return null
  const { lastActiveAt, ...identity } = active
  if (recordActivity)
    recordAccountSessionActivity(identity, lastActiveAt, readAccountPolicy().sessionLifetimeDays * 86_400_000)
  return identity
}

export const endAccountSession = (token: string | undefined) => {
  const userId = token && deleteAccountSessionByToken(tokenDigest(token))
  // The session's other tabs. The browser that signs out does not wait for them.
  if (userId) void closeLiveStreams(userId)
}

export const checkAccountSession = (identity: AccountSessionIdentity) => {
  const active = findActiveAccountSession(identity)
  return active ? { passwordChangeRequired: Boolean(active.passwordChangeRequired) } : null
}

type AccountSessionState = { id: string; sessionVersion: number; disabled: boolean }

export const isCurrentAccountSession = (account: AccountSessionState, identity: AccountSessionIdentity) =>
  account.id === identity.userId &&
  !account.disabled &&
  account.sessionVersion === identity.sessionVersion &&
  Boolean(checkAccountSession(identity))

export const revokeAccountSessions = (actor: AccountSessionIdentity, userId: string, sessionId: string | null) => {
  const count = revokeActiveAccountSessions(actor, userId, sessionId)
  if (count === null) {
    throw new PublicActionError('Your access changed. Sign in again and retry.', {
      messageKey: 'errors.auth.accessChanged',
      code: 'forbidden',
      status: 403
    })
  }
  return count
}
