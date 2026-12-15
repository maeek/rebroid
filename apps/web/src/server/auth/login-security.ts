import { createHash } from 'node:crypto'
import 'server-only'
import { readAccountPolicy } from '@/server/persistence/account-policy-repository'
import { clearPersistentRateLimits, consumePersistentRateLimit } from '@/server/persistence/auth-security-repository'

const rateLimitKey = (kind: 'account-source' | 'source', ...values: string[]) =>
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
