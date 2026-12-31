import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { updateAccountPolicy } from '@/server/persistence/account-policy-repository'
import { listActiveAccountSessions } from '@/server/persistence/account-sessions-repository'
import { getDatabase, resetDatabaseForTests } from '@/server/persistence/database'
import { revokeViewerSessionsForUsers } from '@/server/users/revoke-viewer-sessions'
import { completeTestAdministratorSetup, createTestSessionIdentity } from '@/test/test-administrator'
import {
  checkAccountSession,
  endAccountSession,
  readAccountSession,
  revokeAccountSessions,
  startAccountSession
} from './account-sessions'
import { userService } from './user'
import type { AdministratorMutation } from './user-store'

vi.mock('@/server/users/revoke-viewer-sessions', () => ({
  revokeViewerSessionsForUsers: vi.fn().mockResolvedValue(undefined)
}))

describe('account sessions', () => {
  let directory: string
  let admin: AdministratorMutation

  const createMember = async (username: string) => {
    const user = await userService.createUser({ username, password: 'temporary-password' }, admin)
    return userService.completeRequiredPasswordChange(user.id, 'temporary-password', 'replacement-password')
  }

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'rebroid-account-sessions-'))
    vi.stubEnv('WEB_DATABASE_PATH', join(directory, 'web.sqlite'))
    vi.stubEnv('INITIAL_ADMIN_PASSWORD', 'initial-admin-password')
    admin = await completeTestAdministratorSetup()
  })

  afterEach(async () => {
    vi.useRealTimers()
    resetDatabaseForTests()
    vi.unstubAllEnvs()
    await rm(directory, { recursive: true, force: true })
  })

  it('rejects a revoked token after a restart and keeps the acting browser signed in', async () => {
    const user = await createMember('member')
    const current = createTestSessionIdentity(user)
    const { identity: other, token } = startAccountSession(user, 'Mozilla/5.0 (X11; Linux x86_64) Firefox/140.0')!

    expect(listActiveAccountSessions(user.id, current.sessionId)).toMatchObject([
      { id: current.sessionId, current: true },
      { id: other.sessionId, current: false, browser: 'Firefox', operatingSystem: 'Linux' }
    ])
    expect(readAccountSession(token)).toEqual(other)
    expect(revokeAccountSessions(current, user.id, current.sessionId)).toBe(0)
    expect(revokeAccountSessions(current, user.id, other.sessionId)).toBe(1)
    resetDatabaseForTests()
    expect(readAccountSession(token)).toBeNull()
    expect(checkAccountSession(current)).not.toBeNull()
    expect(() => revokeAccountSessions(other, user.id, null)).toThrow('Your access changed')
  })

  it('opens a session with its token only, which the database does not hold', async () => {
    const { identity, token } = startAccountSession(await createMember('member'), 'Test browser')!
    const stored = getDatabase().prepare('SELECT * FROM account_sessions WHERE id = ?').get(identity.sessionId) as {
      token_digest: string
    }
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(JSON.stringify(stored)).not.toContain(token)
    for (const guess of [undefined, '', identity.sessionId, stored.token_digest, token.slice(0, -1)])
      expect(readAccountSession(guess)).toBeNull()
  })

  it('limits bulk and individual revocation to the intended account', async () => {
    const member = await createMember('member')
    const another = await createMember('another')
    const current = createTestSessionIdentity(member)
    const other = createTestSessionIdentity(member)
    const foreign = createTestSessionIdentity(another)

    expect(revokeAccountSessions(current, member.id, foreign.sessionId)).toBe(0)
    expect(() => revokeAccountSessions(current, another.id, null)).toThrow('Your access changed')
    expect(revokeAccountSessions(current, member.id, null)).toBe(1)
    expect(checkAccountSession(other)).toBeNull()
    expect(checkAccountSession(current)).not.toBeNull()
    expect(revokeAccountSessions(admin.identity, another.id, null)).toBe(1)
    expect(checkAccountSession(foreign)).toBeNull()
    expect(checkAccountSession(admin.identity)).not.toBeNull()
  })

  it('extends a session with activity and signs out only the initiating browser', async () => {
    const user = await createMember('member')
    updateAccountPolicy(policy => ({ ...policy, sessionLifetimeDays: 2 }))
    vi.useFakeTimers({ toFake: ['Date'] })
    const now = Date.now()
    const original = startAccountSession(user, 'Test browser')!
    const visited = startAccountSession(user, 'Test browser')!
    vi.setSystemTime(now + 2 * 86_400_000 - 60_000)
    // A page that only asks whether it is still signed in does not extend the session.
    expect(readAccountSession(original.token)).toEqual(original.identity)
    expect(readAccountSession(visited.token, { recordActivity: true })).toEqual(visited.identity)
    vi.setSystemTime(now + 2 * 86_400_000 + 60_000)
    expect(readAccountSession(original.token)).toBeNull()
    expect(readAccountSession(visited.token)).toEqual(visited.identity)

    const current = createTestSessionIdentity(user)
    endAccountSession(visited.token)
    expect(readAccountSession(visited.token)).toBeNull()
    expect(checkAccountSession(current)).not.toBeNull()
  })

  it('closes the live streams of an account when it signs out or a new session ends an older one', async () => {
    const user = await createMember('member')
    updateAccountPolicy(policy => ({ ...policy, maxSessionsPerUser: 2 }))
    const revoke = vi.mocked(revokeViewerSessionsForUsers)
    const closed = [[user.id], expect.any(AbortSignal), 'events']
    revoke.mockClear()

    vi.useFakeTimers({ toFake: ['Date'] })
    const oldest = createTestSessionIdentity(user)
    vi.setSystemTime(Date.now() + 1_000)
    const second = startAccountSession(user, 'Test browser')!
    expect(revoke).not.toHaveBeenCalled()
    createTestSessionIdentity(user)
    expect(checkAccountSession(oldest)).toBeNull()
    expect(revoke.mock.calls).toEqual([closed])

    revoke.mockRejectedValueOnce(new Error('unavailable'))
    endAccountSession(second.token)
    expect(readAccountSession(second.token)).toBeNull()
    expect(revoke.mock.calls).toEqual([closed, closed])
    // A browser whose session is gone can still sign out.
    endAccountSession(second.token)
    endAccountSession(undefined)
    expect(revoke).toHaveBeenCalledTimes(2)
  })
})
