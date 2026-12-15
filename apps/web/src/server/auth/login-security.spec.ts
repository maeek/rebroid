import { beforeEach, describe, expect, it, vi } from 'vitest'
import { readAccountPolicy } from '@/server/persistence/account-policy-repository'
import { clearPersistentRateLimits, consumePersistentRateLimit } from '@/server/persistence/auth-security-repository'
import { normalizeStoredAccountPolicy } from '@/shared/model/settings/account-policy'
import { clearLoginAccountAttempts, consumeLoginAttempt } from './login-security'

vi.mock('@/server/persistence/account-policy-repository', () => ({ readAccountPolicy: vi.fn() }))

vi.mock('@/server/persistence/auth-security-repository', () => ({
  clearPersistentRateLimits: vi.fn(),
  consumePersistentRateLimit: vi.fn()
}))

describe('login throttling', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.mocked(readAccountPolicy).mockReturnValue(normalizeStoredAccountPolicy(null))
  })

  it('uses the account policy limits and window', () => {
    vi.mocked(readAccountPolicy).mockReturnValue(
      normalizeStoredAccountPolicy({ lockoutAttempts: 5, lockoutWindowMinutes: 30, sourceAttemptLimit: 200 })
    )
    vi.mocked(consumePersistentRateLimit).mockReturnValue(true)
    const { accountKey } = consumeLoginAttempt('account', 'source')
    expect(consumePersistentRateLimit).toHaveBeenNthCalledWith(1, expect.any(String), 200, 1_800_000)
    expect(consumePersistentRateLimit).toHaveBeenNthCalledWith(2, accountKey, 5, 1_800_000)
  })

  it('leaves the account budget untouched when the source is exhausted', () => {
    vi.mocked(consumePersistentRateLimit).mockReturnValue(false)
    expect(consumeLoginAttempt('account', 'source').allowed).toBe(false)
    expect(consumePersistentRateLimit).toHaveBeenCalledExactlyOnceWith(expect.any(String), 50, 900_000)
  })

  it('clears only the account budget after successful authentication', () => {
    vi.mocked(consumePersistentRateLimit).mockReturnValue(true)
    const { allowed, accountKey } = consumeLoginAttempt('account', 'source')
    expect(allowed).toBe(true)
    expect(consumePersistentRateLimit).toHaveBeenNthCalledWith(2, accountKey, 10, 900_000)
    clearLoginAccountAttempts(accountKey)
    expect(clearPersistentRateLimits).toHaveBeenCalledExactlyOnceWith([accountKey])
  })

  it('isolates an account’s attempt budget by source', () => {
    vi.mocked(consumePersistentRateLimit).mockReturnValue(true)
    const first = consumeLoginAttempt('account', '192.0.2.1')
    const second = consumeLoginAttempt('ACCOUNT', '192.0.2.2')
    expect(first.accountKey).not.toBe(second.accountKey)
    expect(first.accountKey).toBe(consumeLoginAttempt('ACCOUNT', '192.0.2.1').accountKey)
  })
})
