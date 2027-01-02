import { createHash } from 'node:crypto'
import 'server-only'
import { clientNetwork } from '@/server/http/client-address'
import { readAccountPolicy } from '@/server/persistence/account-policy-repository'
import { clearPersistentRateLimits, consumePersistentRateLimit } from '@/server/persistence/auth-security-repository'
import { decryptMfaSecret, verifyTotp } from './mfa-crypto'

/** Attempts that count per account and not per address, because they take a session or the right password. */
type AccountAttempt = 'confirmation' | 'sign-in-code'

const rateLimitKey = (kind: 'account-source' | 'source' | AccountAttempt, ...values: string[]) =>
  createHash('sha256')
    .update(JSON.stringify([kind, ...values.map(value => value.trim().toLowerCase())]))
    .digest('hex')

export const consumeLoginAttempt = (username: string, source: string) => {
  const network = clientNetwork(source)
  const accountKey = rateLimitKey('account-source', username, network)
  const sourceKey = rateLimitKey('source', network)
  const { sourceAttemptLimit, lockoutAttempts, lockoutWindowMinutes } = readAccountPolicy()
  const windowMs = lockoutWindowMinutes * 60_000
  const sourceAllowed = consumePersistentRateLimit(sourceKey, sourceAttemptLimit, windowMs)
  const allowed = sourceAllowed && consumePersistentRateLimit(accountKey, lockoutAttempts, windowMs)
  return { allowed, accountKey }
}

export const clearLoginAccountAttempts = (accountKey: string) => clearPersistentRateLimits([accountKey])

export const consumeAccountAttempt = (kind: AccountAttempt, userId: string) => {
  const { lockoutAttempts, lockoutWindowMinutes } = readAccountPolicy()
  return consumePersistentRateLimit(rateLimitKey(kind, userId), lockoutAttempts, lockoutWindowMinutes * 60_000)
}

export const clearAccountAttempts = (kind: AccountAttempt, userId: string) =>
  clearPersistentRateLimits([rateLimitKey(kind, userId)])

/** Whether an authenticator code is right and new. It is used up by this, for as long as it would stay valid. */
export const consumeTotpCode = (userId: string, mfaSecretEncrypted: string, code: string) => {
  if (!verifyTotp(decryptMfaSecret(mfaSecretEncrypted), code)) return false
  const replayKey = createHash('sha256')
    .update(`totp:${userId}:${mfaSecretEncrypted}:${code.replaceAll(/\s/g, '')}`)
    .digest('hex')
  return consumePersistentRateLimit(replayKey, 1, 90_000)
}
