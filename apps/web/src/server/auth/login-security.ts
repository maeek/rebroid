import { createHash } from 'node:crypto'
import 'server-only'
import { readAccountPolicy } from '@/server/persistence/account-policy-repository'
import { clearPersistentRateLimits, consumePersistentRateLimit } from '@/server/persistence/auth-security-repository'
import { decryptMfaSecret, verifyTotp } from './mfa-crypto'

const rateLimitKey = (kind: 'account-source' | 'confirmation' | 'source', ...values: string[]) =>
  createHash('sha256')
    .update(JSON.stringify([kind, ...values.map(value => value.trim().toLowerCase())]))
    .digest('hex')

export const consumeLoginAttempt = (username: string, source: string) => {
  const accountKey = rateLimitKey('account-source', username, source)
  const sourceKey = rateLimitKey('source', source)
  const { sourceAttemptLimit, lockoutAttempts, lockoutWindowMinutes } = readAccountPolicy()
  const windowMs = lockoutWindowMinutes * 60_000
  const sourceAllowed = consumePersistentRateLimit(sourceKey, sourceAttemptLimit, windowMs)
  const allowed = sourceAllowed && consumePersistentRateLimit(accountKey, lockoutAttempts, windowMs)
  return { allowed, accountKey }
}

export const clearLoginAccountAttempts = (accountKey: string) => clearPersistentRateLimits([accountKey])

/** Counts per account and not per address, because whoever confirms is already signed in to it. */
export const consumeConfirmationAttempt = (userId: string) => {
  const { lockoutAttempts, lockoutWindowMinutes } = readAccountPolicy()
  const windowMs = lockoutWindowMinutes * 60_000
  return consumePersistentRateLimit(rateLimitKey('confirmation', userId), lockoutAttempts, windowMs)
}

export const clearConfirmationAttempts = (userId: string) =>
  clearPersistentRateLimits([rateLimitKey('confirmation', userId)])

/** Whether an authenticator code is right and new. It is used up by this, for as long as it would stay valid. */
export const consumeTotpCode = (userId: string, mfaSecretEncrypted: string, code: string) => {
  if (!verifyTotp(decryptMfaSecret(mfaSecretEncrypted), code)) return false
  const replayKey = createHash('sha256')
    .update(`totp:${userId}:${mfaSecretEncrypted}:${code.replaceAll(/\s/g, '')}`)
    .digest('hex')
  return consumePersistentRateLimit(replayKey, 1, 90_000)
}
