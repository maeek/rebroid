import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import MfaSetupPage from '@/app/(auth)/account/mfa-setup/page'
import { getServerAuthSession } from '@/server/auth/auth'
import { getCurrentUser } from '@/server/auth/authorization'
import { completeTestAdministratorSetup } from '@/server/auth/test-administrator'
import { userService } from '@/server/auth/user'
import { resetDatabaseForTests } from '@/server/persistence/database'
import { AccountMfaSettings } from './account-mfa-settings'

vi.mock('@/server/auth/auth', () => ({ getServerAuthSession: vi.fn() }))
vi.mock('@/server/users/revoke-viewer-sessions', () => ({ revokeViewerSessionsForUsers: vi.fn() }))
vi.mock('@/server/auth/mfa-crypto', async importOriginal => ({
  ...(await importOriginal<typeof import('@/server/auth/mfa-crypto')>()),
  // RFC 6238 test vector at 59 seconds, truncated to six digits.
  createMfaSecret: () => 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'
}))

afterEach(() => {
  resetDatabaseForTests()
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

it('keeps recovery codes readable and copyable on the setup page after MFA revokes the initiating session', async () => {
  vi.stubEnv('WEB_DATABASE_PATH', ':memory:')
  vi.stubEnv('INITIAL_ADMIN_PASSWORD', 'initial-admin-password')
  vi.stubEnv('MFA_ENCRYPTION_KEY', 'mfa-regression-fixture-encryption-key')
  vi.spyOn(Date, 'now').mockReturnValue(59_000)
  const { identity } = await completeTestAdministratorSetup()
  vi.mocked(getServerAuthSession).mockResolvedValue({
    expires: new Date(86_400_000).toISOString(),
    user: { id: identity.userId, ...identity }
  })
  const { unmount } = render(<AccountMfaSettings initialEnabled={false} />)
  expect(screen.getByRole('link', { name: 'Set up MFA' })).toHaveAttribute('href', '/account/mfa-setup')
  unmount()

  render(await MfaSetupPage())
  fireEvent.change(screen.getByLabelText('Current password'), { target: { value: 'replacement-admin-password' } })
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
  fireEvent.change(await screen.findByLabelText('Authentication code'), { target: { value: '287082' } })
  fireEvent.click(screen.getByRole('button', { name: 'Verify and enable' }))
  expect(await screen.findByRole('heading', { name: 'Save your recovery codes' })).toBeVisible()
  await expect(getCurrentUser('api')).rejects.toMatchObject({ status: 401 })

  // Returning from an authenticator app normally wakes the protected shell's session check.
  const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(new Response(null, { status: 401 }))
  vi.stubGlobal('fetch', fetch)
  fireEvent.focus(window)
  expect(fetch).not.toHaveBeenCalledWith('/api/auth/session-status', expect.anything())
  const writeText = vi.fn<(text: string) => Promise<void>>().mockResolvedValue(undefined)
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
  fireEvent.click(screen.getByRole('button', { name: 'Copy recovery codes' }))
  expect(await screen.findByRole('button', { name: 'Copied' })).toBeVisible()
  const codes = writeText.mock.calls[0][0].split('\n')
  expect(codes).toHaveLength(10)
  expect(new Set(codes).size).toBe(codes.length)
  expect(screen.getByText(codes.join(' '), { selector: 'pre' })).toBeVisible()
  expect(screen.getByRole('button', { name: 'I saved my codes. Sign in again' })).toBeVisible()
  await expect(userService.authenticate('admin', 'replacement-admin-password', codes[0])).resolves.not.toBeNull()
})
