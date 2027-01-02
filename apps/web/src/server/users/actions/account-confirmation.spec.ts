import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { recordAuditEvent } from '@/server/audit/events'
import { getAuthenticatedUser, getCurrentUser, getMfaSetupUser } from '@/server/auth/authorization'
import { encryptMfaSecret } from '@/server/auth/mfa-crypto'
import { userService } from '@/server/auth/user'
import { mutateUsersFile } from '@/server/auth/user-store'
import { updateAccountPolicy } from '@/server/persistence/account-policy-repository'
import { resetDatabaseForTests } from '@/server/persistence/database'
import { saveMfaSetup } from '@/server/persistence/mfa-setup-repository'
import { completeTestAdministratorSetup } from '@/test/test-administrator'
import { changeCurrentPasswordAction } from './change-current-password-action'
import { completeRequiredPasswordChangeAction } from './complete-required-password-change-action'
import { beginMfaSetupAction, confirmMfaSetupAction, disableMfaAction } from './mfa-actions'

vi.mock('@/server/audit/events', () => ({ recordAuditEvent: vi.fn() }))
vi.mock('@/server/auth/authorization', () => ({
  getAuthenticatedUser: vi.fn(),
  getCurrentUser: vi.fn(),
  getMfaSetupUser: vi.fn()
}))
vi.mock('@/server/observability/request-id', () => ({ getRequestId: () => Promise.resolve('test-request') }))
vi.mock('@/server/users/revoke-viewer-sessions', () => ({ revokeViewerSessionsForUsers: vi.fn() }))

const currentPassword = 'replacement-admin-password'
const newPassword = 'another-admin-password'
// The code of this RFC 6238 test secret at 59 seconds.
const secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'
const code = '287082'

const events = () => vi.mocked(recordAuditEvent).mock.calls.map(([event]) => [event.action, event.outcome])
const tooMany = { ok: false, error: { code: 'rate_limited', messageKey: 'errors.auth.tooManyConfirmations' } }
const changeAdministrator = (change: { mfa?: boolean; passwordChangeRequired?: boolean }) =>
  mutateUsersFile(file => {
    const user = file.users.find(item => item.id === 'admin')!
    if (change.mfa) user.mfaSecretEncrypted = encryptMfaSecret(secret)
    if (change.passwordChangeRequired) user.passwordChangeRequired = true
  })

beforeEach(async () => {
  vi.stubEnv('WEB_DATABASE_PATH', ':memory:')
  vi.stubEnv('INITIAL_ADMIN_PASSWORD', 'initial-admin-password')
  vi.stubEnv('MFA_ENCRYPTION_KEY', 'confirmation-test-only-mfa-encryption-key')
  vi.spyOn(Date, 'now').mockReturnValue(59_000)
  await completeTestAdministratorSetup()
  updateAccountPolicy(policy => ({ ...policy, lockoutAttempts: 3 }))
  const administrator = async () => (await userService.getUserById('admin'))!
  vi.mocked(getAuthenticatedUser).mockImplementation(administrator)
  vi.mocked(getCurrentUser).mockImplementation(administrator)
  vi.mocked(getMfaSetupUser).mockImplementation(administrator)
  vi.mocked(recordAuditEvent).mockClear()
})

afterEach(() => {
  resetDatabaseForTests()
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

it('stops guesses of the code of someone who knows the password, and refuses the right code after them', async () => {
  await changeAdministrator({ mfa: true })
  await disableMfaAction({ currentPassword, code: '000000' })
  await disableMfaAction({ currentPassword, code: '000001' })
  // The right password alone must not clear the count.
  await expect(beginMfaSetupAction(currentPassword)).resolves.toMatchObject({
    error: { messageKey: 'errors.mfa.alreadyEnabled' }
  })

  await expect(disableMfaAction({ currentPassword, code })).resolves.toMatchObject(tooMany)
  await expect(userService.getUserById('admin')).resolves.toMatchObject({ mfaEnabled: true })
  expect(events()).toEqual([
    ['auth.mfa.disable', 'failure'],
    ['auth.mfa.disable', 'failure'],
    ['auth.mfa.enable', 'failure'],
    ['auth.confirmation.lockout', 'failure']
  ])

  vi.mocked(Date.now).mockReturnValue(59_000 + 15 * 60_000)
  await expect(disableMfaAction({ currentPassword, code: '000000' })).resolves.toMatchObject({
    error: { messageKey: 'errors.mfa.credentialsIncorrect' }
  })
})

it('counts wrong passwords across every form that asks for one', async () => {
  const wrong = { currentPassword: 'wrong-password', newPassword }
  await changeCurrentPasswordAction(wrong)
  await beginMfaSetupAction('wrong-password')
  await changeAdministrator({ passwordChangeRequired: true })
  await completeRequiredPasswordChangeAction(wrong)

  await expect(completeRequiredPasswordChangeAction({ currentPassword, newPassword })).resolves.toMatchObject(tooMany)
  await expect(changeCurrentPasswordAction({ currentPassword, newPassword })).resolves.toMatchObject(tooMany)
  await expect(beginMfaSetupAction(currentPassword)).resolves.toMatchObject(tooMany)
})

it('does not count a new password that the policy refuses', async () => {
  const refused = { currentPassword, newPassword: 'x'.repeat(129) }
  for (let attempt = 0; attempt < 4; attempt += 1)
    await expect(changeCurrentPasswordAction(refused)).resolves.toMatchObject({ error: { code: 'validation' } })
  await expect(changeCurrentPasswordAction({ currentPassword, newPassword })).resolves.toMatchObject({ ok: true })
})

it('records a changed password and MFA turned on and off for the account, and clears the count', async () => {
  await changeCurrentPasswordAction({ currentPassword: 'wrong-password', newPassword })
  await changeCurrentPasswordAction({ currentPassword, newPassword })
  await expect(beginMfaSetupAction(newPassword)).resolves.toMatchObject({ ok: true })
  // Starting the setup changes nothing yet.
  expect(events()).toEqual([
    ['auth.password.change', 'failure'],
    ['auth.password.change', 'success']
  ])

  saveMfaSetup('admin', encryptMfaSecret(secret))
  await expect(confirmMfaSetupAction(code)).resolves.toMatchObject({ ok: true })
  await expect(disableMfaAction({ currentPassword: newPassword, code })).resolves.toMatchObject({ ok: true })
  expect(events().slice(2)).toEqual([
    ['auth.mfa.enable', 'success'],
    ['auth.mfa.disable', 'success']
  ])
  expect(recordAuditEvent).toHaveBeenLastCalledWith(
    expect.objectContaining({ actorUserId: 'admin', category: 'auth', resourceType: 'user', resourceId: 'admin' })
  )
})
