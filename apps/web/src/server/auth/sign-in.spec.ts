import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { GET as sessionStatus } from '@/app/api/auth/session-status/route'
import { POST as signIn } from '@/app/api/auth/sign-in/route'
import { POST as signOut } from '@/app/api/auth/sign-out/route'
import { recordAuditEvent } from '@/server/audit/events'
import { updateAccountPolicy } from '@/server/persistence/account-policy-repository'
import { listActiveAccountSessions } from '@/server/persistence/account-sessions-repository'
import { resetDatabaseForTests } from '@/server/persistence/database'
import { completeTestAdministratorSetup } from '@/test/test-administrator'
import { encryptMfaSecret, hashRecoveryCode } from './mfa-crypto'
import { mutateUsersFile } from './user-store'

const browser = vi.hoisted(() => ({
  headers: new Headers(),
  cookies: new Map<string, { value: string; options: Record<string, unknown> }>()
}))
vi.mock('next/headers', () => ({
  headers: () => Promise.resolve(browser.headers),
  cookies: () =>
    Promise.resolve({
      get: (name: string) => browser.cookies.get(name),
      set: (name: string, value: string, options: Record<string, unknown>) =>
        options.maxAge === 0 ? browser.cookies.delete(name) : browser.cookies.set(name, { value, options })
    })
}))
vi.mock('@/server/audit/events', () => ({ recordAuditEvent: vi.fn() }))
vi.mock('@/server/users/revoke-viewer-sessions', () => ({ revokeViewerSessionsForUsers: vi.fn() }))

const password = 'replacement-admin-password'
const cookie = '__Host-rebroid-session'
const send = (body: unknown) =>
  signIn(new Request('https://rebroid.example/api/auth/sign-in', { method: 'POST', body: JSON.stringify(body) }))
const actions = () => vi.mocked(recordAuditEvent).mock.calls.map(([event]) => event.action)
const sessions = () => listActiveAccountSessions('admin')

beforeEach(async () => {
  vi.stubEnv('WEB_DATABASE_PATH', ':memory:')
  vi.stubEnv('INITIAL_ADMIN_PASSWORD', 'initial-admin-password')
  vi.stubEnv('MFA_ENCRYPTION_KEY', 'sign-in-test-only-mfa-encryption-key')
  browser.headers = new Headers({ 'x-forwarded-proto': 'https' })
  browser.cookies.clear()
  await completeTestAdministratorSetup()
})

afterEach(() => {
  resetDatabaseForTests()
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

it('signs in, keeps the token out of the answer and of reach for scripts, and signs out', async () => {
  expect((await sessionStatus()).status).toBe(401)
  const before = sessions().length
  const response = await send({ username: ' ADMIN ', password })
  expect(response.status).toBe(200)
  expect(response.headers.get('cache-control')).toBe('no-store')
  const answer = await response.text()
  expect(JSON.parse(answer)).toMatchObject({ data: { codeRequired: false, passwordChangeRequired: false } })
  const { value, options } = browser.cookies.get(cookie)!
  expect(answer).not.toContain(value)
  expect(options).toMatchObject({ httpOnly: true, secure: true, sameSite: 'lax', path: '/' })
  expect(options).not.toHaveProperty('domain')
  expect(actions()).toEqual(['auth.login.success'])
  expect(sessions()).toHaveLength(before + 1)
  expect((await sessionStatus()).status).toBe(204)

  expect((await signOut()).status).toBe(200)
  expect(browser.cookies.has(cookie)).toBe(false)
  expect(sessions()).toHaveLength(before)
  browser.cookies.set(cookie, { value, options })
  expect((await sessionStatus()).status).toBe(401)
})

it('gives plain HTTP a cookie of its own, which HTTPS does not read', async () => {
  browser.headers = new Headers({ 'x-forwarded-proto': 'http' })
  await send({ username: 'admin', password })
  expect(browser.cookies.get('rebroid-session')?.options).toMatchObject({ httpOnly: true, secure: false })
  expect((await sessionStatus()).status).toBe(204)
  browser.headers = new Headers({ 'x-forwarded-proto': 'https' })
  expect((await sessionStatus()).status).toBe(401)
})

it('refuses wrong credentials and unreadable requests with the same answer', async () => {
  for (const body of [
    { username: 'admin', password: 'wrong-password' },
    { username: 'nobody', password },
    { username: 'admin' },
    { username: 'admin', password: 'ą'.repeat(300) },
    null
  ]) {
    const response = await send(body)
    expect(response.status).toBe(401)
    await expect(response.json()).resolves.toMatchObject({
      error: { code: 'unauthenticated', messageKey: 'errors.auth.invalidCredentials' }
    })
  }
  expect(browser.cookies.size).toBe(0)
  expect(actions()).toEqual(['auth.login.failure', 'auth.login.failure'])
})

it('asks for the code after the right password only, and opens no session before it', async () => {
  vi.spyOn(Date, 'now').mockReturnValue(59_000)
  await mutateUsersFile(file => {
    file.users.find(user => user.id === 'admin')!.mfaSecretEncrypted = encryptMfaSecret(
      'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'
    )
  })
  expect((await send({ username: 'admin', password: 'wrong-password' })).status).toBe(401)
  await expect((await send({ username: 'admin', password })).json()).resolves.toMatchObject({
    data: { codeRequired: true }
  })
  expect(browser.cookies.size).toBe(0)
  expect((await send({ username: 'admin', password, code: '000000' })).status).toBe(401)
  expect(browser.cookies.size).toBe(0)
  // RFC 6238 test vector at 59 seconds.
  expect((await send({ username: 'admin', password, code: '287082' })).status).toBe(200)
  expect(browser.cookies.has(cookie)).toBe(true)
  expect(actions()).toEqual([
    'auth.login.failure',
    'auth.primary_credentials.success',
    'auth.login.failure',
    'auth.login.success'
  ])
})

it('counts the right password without its code as an attempt, so that nobody can guess codes without end', async () => {
  await mutateUsersFile(file => {
    file.users.find(user => user.id === 'admin')!.mfaSecretEncrypted = encryptMfaSecret(
      'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'
    )
  })
  updateAccountPolicy(policy => ({ ...policy, lockoutAttempts: 3 }))
  for (let attempt = 0; attempt < 3; attempt += 1)
    expect((await send({ username: 'admin', password })).status).toBe(200)
  expect((await send({ username: 'admin', password })).status).toBe(401)
  expect(actions().at(-1)).toBe('auth.login.lockout')
})

it('limits the codes of an account whatever address they come from, and still takes a recovery code', async () => {
  vi.spyOn(Date, 'now').mockReturnValue(59_000)
  const recoveryCode = '01234567-89abcdef'
  await mutateUsersFile(file => {
    const user = file.users.find(item => item.id === 'admin')!
    user.mfaSecretEncrypted = encryptMfaSecret('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ')
    user.mfaRecoveryCodeHashes = [hashRecoveryCode('admin', recoveryCode)]
  })
  updateAccountPolicy(policy => ({ ...policy, lockoutAttempts: 3 }))
  let address = 0
  const sendFromNewAddress = (body: { password: string; code?: string }) =>
    signIn(
      new Request('https://rebroid.example/api/auth/sign-in', {
        method: 'POST',
        headers: { 'x-forwarded-for': `192.0.2.${(address += 1)}` },
        body: JSON.stringify({ username: 'admin', ...body })
      })
    )

  // Without the password nobody can use up the attempts.
  for (let attempt = 0; attempt < 4; attempt += 1)
    await sendFromNewAddress({ password: 'wrong-password', code: '000000' })
  for (let attempt = 0; attempt < 3; attempt += 1) {
    await sendFromNewAddress({ password, code: '000000' })
    expect(actions().at(-1)).toBe('auth.login.failure')
  }
  // RFC 6238 test vector at 59 seconds.
  expect((await sendFromNewAddress({ password, code: '287082' })).status).toBe(401)
  expect(actions().at(-1)).toBe('auth.login.lockout')
  expect((await sendFromNewAddress({ password, code: recoveryCode })).status).toBe(200)
})
