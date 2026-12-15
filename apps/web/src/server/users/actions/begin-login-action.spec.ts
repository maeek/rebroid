import { describe, expect, it, vi } from 'vitest'
import { consumeLoginAttempt, clearLoginAccountAttempts } from '@/server/auth/login-security'
import { beginLoginAction } from './begin-login-action'
vi.mock('next/headers', () => ({ headers: () => Promise.resolve(new Headers()) }))
vi.mock('@/server/actions/safe-action', () => ({ runSafeAction: (operation: () => unknown) => operation() }))
vi.mock('@/server/audit/events', () => ({ recordAuditEvent: vi.fn() }))
vi.mock('@/server/auth/user', () => ({
  userService: { verifyPrimaryCredentials: () => Promise.resolve({ mfaRequired: true }) }
}))
vi.mock('@/server/auth/login-security', () => ({
  consumeLoginAttempt: vi.fn(),
  clearLoginAccountAttempts: vi.fn()
}))
describe('primary authentication', () => {
  it('preserves second-factor failure counters after password verification', async () => {
    vi.mocked(consumeLoginAttempt).mockReturnValue({ allowed: true, accountKey: 'account' })
    await expect(beginLoginAction({ username: 'user', password: 'password' })).resolves.toMatchObject({
      mfaRequired: true
    })
    expect(clearLoginAccountAttempts).not.toHaveBeenCalled()
  })

  it('names the translation of a refused sign-in', async () => {
    vi.mocked(consumeLoginAttempt).mockReturnValue({ allowed: false, accountKey: 'account' })
    await expect(beginLoginAction({ username: 'user', password: 'password' })).rejects.toMatchObject({
      code: 'unauthenticated',
      message: 'The username or password is incorrect.',
      messageKey: 'errors.auth.invalidCredentials'
    })
  })
})
