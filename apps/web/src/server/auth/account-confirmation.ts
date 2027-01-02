import 'server-only'
import { auditActorLabel, type AuditActor } from '@/server/audit/actor-label'
import { recordAuditEvent } from '@/server/audit/events'
import { PublicActionError } from '@/server/errors/public-action-error'
import { clearAccountAttempts, consumeAccountAttempt } from './login-security'

type AccountAction = 'auth.mfa.enable' | 'auth.mfa.disable' | 'auth.password.change'

const recordEvent = (
  user: AuditActor,
  action: AccountAction | 'auth.confirmation.lockout',
  outcome: 'success' | 'failure',
  details?: Record<string, unknown>
) =>
  recordAuditEvent({
    actorUserId: user.id,
    actorLabel: auditActorLabel(user),
    category: 'auth',
    action,
    outcome,
    resourceType: 'user',
    resourceId: user.id,
    details
  })

/** Records that an account changed how it signs in. */
export const recordAccountChange = (user: AuditActor, action: AccountAction) => recordEvent(user, action, 'success')

/**
 * Counts an attempt of a signed-in account to confirm who it is with its password or a code, and refuses one too many.
 * Call it before the check, so that requests sent at the same time count as well.
 */
export const countConfirmationAttempt = (user: AuditActor, action: string) => {
  if (consumeAccountAttempt('confirmation', user.id)) return
  recordEvent(user, 'auth.confirmation.lockout', 'failure', { action })
  throw new PublicActionError('Too many failed attempts. Try again later.', {
    messageKey: 'errors.auth.tooManyConfirmations',
    code: 'rate_limited',
    status: 429
  })
}

/**
 * Runs a change of an account that checks its password or a code. Only a finished change clears the count: the right
 * password alone must not allow more guesses of the code.
 */
export const withConfirmationLimit = async <Result>(
  user: AuditActor,
  action: AccountAction,
  change: () => Promise<Result>
) => {
  countConfirmationAttempt(user, action)
  try {
    const result = await change()
    clearAccountAttempts('confirmation', user.id)
    return result
  } catch (error) {
    recordEvent(user, action, 'failure')
    throw error
  }
}
