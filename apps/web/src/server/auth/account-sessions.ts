import 'server-only'
import { PublicActionError } from '@/server/errors/public-action-error'
import { readAccountPolicy } from '@/server/persistence/account-policy-repository'
import {
  findActiveAccountSession,
  insertAccountSession,
  recordAccountSessionActivity,
  revokeActiveAccountSessions
} from '@/server/persistence/account-sessions-repository'
import { getAuthEpoch } from '@/server/persistence/auth-security-repository'
import { accountPolicyLimits } from '@/shared/model/settings/account-policy'
import { describeAccountSessionDevice } from './account-session-device'
import type { AccountSessionIdentity } from './session-identity'

/** The cookie outlives every allowed session lifetime: the stored session decides when it ends. */
export const accountSessionCookieMaxAgeSeconds = accountPolicyLimits.sessionLifetimeDays.max * 24 * 60 * 60

export const accountSessionLifetimeMs = () => readAccountPolicy().sessionLifetimeDays * 86_400_000

export const startAccountSession = (user: { id: string; sessionVersion: number }, userAgent: unknown) => {
  const authEpoch = getAuthEpoch()
  const policy = readAccountPolicy()
  const sessionId = insertAccountSession(
    user.id,
    user.sessionVersion,
    describeAccountSessionDevice(userAgent),
    policy.sessionLifetimeDays * 86_400_000,
    policy.maxSessionsPerUser
  )
  return sessionId ? { userId: user.id, sessionVersion: user.sessionVersion, sessionId, authEpoch } : null
}

export const checkAccountSession = (identity: AccountSessionIdentity, { recordActivity = false } = {}) => {
  const active = findActiveAccountSession(identity)
  if (!active) return null
  if (recordActivity) recordAccountSessionActivity(identity, active.lastActiveAt)
  return { passwordChangeRequired: Boolean(active.passwordChangeRequired) }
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
