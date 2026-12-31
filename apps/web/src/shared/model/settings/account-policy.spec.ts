import { describe, expect, it } from 'vitest'
import { defaultAccountPolicy, nextMfaRequiredSince, normalizeStoredAccountPolicy } from './account-policy'

describe('account policy', () => {
  it('falls back field by field and drops a grace start that no requirement uses', () => {
    expect(normalizeStoredAccountPolicy(null)).toEqual({ ...defaultAccountPolicy, mfaRequiredSince: null })
    const policy = normalizeStoredAccountPolicy({
      lockoutAttempts: 2,
      sessionIdleTimeoutHours: 3,
      maxSessionsPerUser: 4,
      mfaRequirement: 'optional',
      mfaRequiredSince: 100
    })
    expect(policy.lockoutAttempts).toBe(defaultAccountPolicy.lockoutAttempts)
    expect(policy.sessionIdleTimeoutHours).toBe(0)
    expect(policy.maxSessionsPerUser).toBe(4)
    expect(policy.mfaRequiredSince).toBeNull()
  })

  it('restarts the grace period only when the requirement becomes stricter', () => {
    const optional = normalizeStoredAccountPolicy(null)
    expect(nextMfaRequiredSince(optional, 'admins', 10)).toBe(10)
    const admins = normalizeStoredAccountPolicy({ mfaRequirement: 'admins', mfaRequiredSince: 10 })
    expect(nextMfaRequiredSince(admins, 'admins', 20)).toBe(10)
    expect(nextMfaRequiredSince(admins, 'everyone', 20)).toBe(20)
    const everyone = normalizeStoredAccountPolicy({ mfaRequirement: 'everyone', mfaRequiredSince: 20 })
    expect(nextMfaRequiredSince(everyone, 'admins', 30)).toBe(20)
    expect(nextMfaRequiredSince(everyone, 'optional', 30)).toBeNull()
  })
})
