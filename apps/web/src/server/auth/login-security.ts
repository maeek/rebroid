import { createHash } from 'node:crypto'
import 'server-only'
import { clearPersistentRateLimits, consumePersistentRateLimit } from '@/server/persistence/auth-security-repository'

const rateLimitKey = (kind: 'account-source' | 'source', ...values: string[]) =>
  createHash('sha256')
    .update(JSON.stringify([kind, ...values.map(value => value.trim().toLowerCase())]))
    .digest('hex')

export const loginSourceFromHeaders = (headers: Headers) =>
  headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown'

export const loginSourceFromHeaderRecord = (headers?: Record<string, string | string[] | undefined>) => {
  const forwarded = headers?.['x-forwarded-for']
  const value = Array.isArray(forwarded) ? forwarded[0] : forwarded
  return value?.split(',')[0]?.trim() || 'unknown'
}

export const consumeLoginAttempt = (username: string, source: string) => {
  const accountKey = rateLimitKey('account-source', username, source)
  const sourceKey = rateLimitKey('source', source)
  const sourceAllowed = consumePersistentRateLimit(sourceKey, 50, 15 * 60 * 1000)
  const allowed = sourceAllowed && consumePersistentRateLimit(accountKey, 10, 15 * 60 * 1000)
  return { allowed, accountKey }
}

export const clearLoginAccountAttempts = (accountKey: string) => clearPersistentRateLimits([accountKey])
