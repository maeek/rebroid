import { randomUUID } from 'node:crypto'
import 'server-only'
import { administratorsGroupId } from '@/shared/permissions/effective-access'
import { readAccountPolicy, recordAccountActivity } from './account-policy-repository'
import { getDatabase } from './database'
import { enqueueWebMaintenance, type ViewerRevocationJob } from './web-maintenance-repository'
import type { AccountSessionIdentity } from '@/server/auth/session-identity'
import type { AccountSession } from '@/shared/contracts/account-session'

// Bind `now` and then `liveSessionActiveSince(now)`.
const liveSession = `
  FROM account_sessions AS session
  JOIN users AS account ON account.id = session.user_id AND account.session_version = session.session_version
  WHERE session.expires_at > ? AND session.last_active_at > ? AND account.disabled = 0
`

/** Sessions idle since before this time have ended. Activity is recorded at most every few minutes. */
const liveSessionActiveSince = (now: number) => {
  const idleHours = readAccountPolicy().sessionIdleTimeoutHours
  return idleHours > 0 ? now - idleHours * 3_600_000 : 0
}

/** Returns the new session's id and whether an older one ended for it, or null when the account changed meanwhile. */
export const insertAccountSession = (
  tokenDigest: string,
  userId: string,
  sessionVersion: number,
  device: { browser: string; operatingSystem: string },
  lifetimeMs: number,
  maxSessions: number
) => {
  const client = getDatabase()
  const now = Date.now()
  const id = randomUUID()
  return client
    .transaction(() => {
      client.prepare('DELETE FROM account_sessions WHERE expires_at <= ?').run(now)
      const { changes } = client
        .prepare(
          `
        INSERT INTO account_sessions (
          id, token_digest, user_id, session_version, browser, operating_system, signed_in_at, last_active_at,
          expires_at
        )
        SELECT ?, ?, id, session_version, ?, ?, ?, ?, ? FROM users
        WHERE id = ? AND session_version = ? AND disabled = 0
      `
        )
        .run(
          id,
          tokenDigest,
          device.browser,
          device.operatingSystem,
          now,
          now,
          now + lifetimeMs,
          userId,
          sessionVersion
        )
      if (changes !== 1) return null
      recordAccountActivity(userId, now)
      // Past the limit, the sessions used least recently end. The new session is the most recent.
      const endedAnother =
        maxSessions > 0 &&
        client
          .prepare(
            `DELETE FROM account_sessions WHERE user_id = ? AND id NOT IN (
               SELECT id FROM account_sessions WHERE user_id = ?
               ORDER BY id = ? DESC, last_active_at DESC, signed_in_at DESC LIMIT ?
             )`
          )
          .run(userId, userId, id, maxSessions).changes > 0
      return { id, endedAnother }
    })
    .immediate()
}

export const findActiveAccountSession = (identity: AccountSessionIdentity, now = Date.now()) =>
  getDatabase()
    .prepare(
      `
      SELECT session.last_active_at AS lastActiveAt, account.password_change_required AS passwordChangeRequired
      ${liveSession}
        AND session.id = ? AND session.user_id = ? AND session.session_version = ?
    `
    )
    .get(now, liveSessionActiveSince(now), identity.sessionId, identity.userId, identity.sessionVersion) as
    { lastActiveAt: number; passwordChangeRequired: number } | undefined

export const findActiveAccountSessionByToken = (tokenDigest: string, now = Date.now()) =>
  getDatabase()
    .prepare(
      `
      SELECT session.id AS sessionId, session.user_id AS userId, session.session_version AS sessionVersion,
        session.last_active_at AS lastActiveAt
      ${liveSession}
        AND session.token_digest = ?
    `
    )
    .get(now, liveSessionActiveSince(now), tokenDigest) as
    (AccountSessionIdentity & { lastActiveAt: number }) | undefined

/**
 * A live session by id, for a check without the browser's cookie. Unlike the cookie check, it also refuses an account
 * that must change its password.
 */
export const findActiveAccountSessionById = (sessionId: string, userId: string, now = Date.now()) =>
  getDatabase()
    .prepare(
      `
      SELECT session.id AS sessionId, session.user_id AS userId
      ${liveSession}
        AND session.id = ? AND session.user_id = ? AND account.password_change_required = 0
    `
    )
    .get(now, liveSessionActiveSince(now), sessionId, userId) as { sessionId: string; userId: string } | undefined

const activityIntervalMs = 5 * 60_000

export const recordAccountSessionActivity = (
  identity: Pick<AccountSessionIdentity, 'sessionId' | 'userId'>,
  lastActiveAt: number,
  lifetimeMs: number,
  now = Date.now()
) => {
  if (now - lastActiveAt < activityIntervalMs) return
  const client = getDatabase()
  client.transaction(() => {
    const { changes } = client
      .prepare(
        `UPDATE account_sessions SET last_active_at = ?, expires_at = MAX(expires_at, ?)
         WHERE id = ? AND last_active_at <= ? AND expires_at > ?`
      )
      .run(now, now + lifetimeMs, identity.sessionId, now - activityIntervalMs, now)
    if (changes) recordAccountActivity(identity.userId, now)
  })()
}

type SessionRow = Omit<AccountSession, 'current' | 'signedInAt' | 'lastActiveAt'> & {
  signedInAt: number
  lastActiveAt: number
}

export const listActiveAccountSessions = (userId: string, currentSessionId?: string): AccountSession[] => {
  const now = Date.now()
  const rows = getDatabase()
    .prepare(
      `
      SELECT session.id, session.browser, session.operating_system AS operatingSystem,
        session.signed_in_at AS signedInAt, session.last_active_at AS lastActiveAt
      ${liveSession} AND session.user_id = ?
      ORDER BY session.id IS ? DESC, session.last_active_at DESC, session.signed_in_at DESC, session.id
    `
    )
    .all(now, liveSessionActiveSince(now), userId, currentSessionId ?? null) as SessionRow[]
  return rows.map(row => ({
    ...row,
    signedInAt: new Date(row.signedInAt).toISOString(),
    lastActiveAt: new Date(row.lastActiveAt).toISOString(),
    current: row.id === currentSessionId
  }))
}

/** Returns the account whose session it was, if there was one. */
export const deleteAccountSessionByToken = (tokenDigest: string) =>
  getDatabase()
    .prepare<[string], string>('DELETE FROM account_sessions WHERE token_digest = ? RETURNING user_id')
    .pluck()
    .get(tokenDigest)

export const revokeActiveAccountSessions = (
  actor: AccountSessionIdentity,
  userId: string,
  sessionId: string | null
): number | null => {
  const client = getDatabase()
  const now = Date.now()
  return client
    .transaction(() => {
      const activeActor = findActiveAccountSession(actor, now)
      if (!activeActor || activeActor.passwordChangeRequired) return null
      if (
        actor.userId !== userId &&
        !client
          .prepare('SELECT 1 FROM group_memberships WHERE user_id = ? AND group_id = ?')
          .get(actor.userId, administratorsGroupId)
      ) {
        return null
      }
      return client
        .prepare(
          `
        DELETE FROM account_sessions WHERE id IN (
          SELECT session.id ${liveSession}
            AND session.user_id = ? AND session.id <> ? AND (? IS NULL OR session.id = ?)
        )
      `
        )
        .run(now, liveSessionActiveSince(now), userId, actor.sessionId, sessionId, sessionId).changes
    })
    .immediate()
}

/** Ends every account session. The viewer revocation for every account commits in the same transaction. */
export const revokeAllAccountSessions = (revocation: ViewerRevocationJob) => {
  const client = getDatabase()
  return client
    .transaction(() => {
      const { changes } = client.prepare('DELETE FROM account_sessions').run()
      enqueueWebMaintenance(revocation)
      return changes
    })
    .immediate()
}
