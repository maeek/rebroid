import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { userService } from '@/server/auth/user'
import { completeTestAdministratorSetup, createTestSessionIdentity } from '@/test/test-administrator'
import { readAccountActivity, updateAccountPolicy } from './account-policy-repository'
import { findActiveAccountSession, findActiveAccountSessionById } from './account-sessions-repository'
import { getDatabase, resetDatabaseForTests } from './database'
import type { AccountSessionIdentity } from '@/server/auth/session-identity'

vi.mock('@/server/users/revoke-viewer-sessions', () => ({
  revokeViewerSessionsForUsers: vi.fn().mockResolvedValue(undefined)
}))

describe('findActiveAccountSessionById', () => {
  let directory: string
  let userId: string
  let session: AccountSessionIdentity

  const find = () => findActiveAccountSessionById(session.sessionId, userId)
  const change = (assignment: string) =>
    getDatabase().prepare(`UPDATE users SET ${assignment} WHERE id = ?`).run(userId)

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'rebroid-sessions-repository-'))
    vi.stubEnv('WEB_DATABASE_PATH', join(directory, 'web.sqlite'))
    vi.stubEnv('INITIAL_ADMIN_PASSWORD', 'initial-admin-password')
    const administrator = await completeTestAdministratorSetup()
    const user = (await userService.getUserById(administrator.identity.userId))!
    userId = user.id
    session = createTestSessionIdentity(user)
  })

  afterEach(async () => {
    vi.useRealTimers()
    resetDatabaseForTests()
    vi.unstubAllEnvs()
    await rm(directory, { recursive: true, force: true })
  })

  it('finds the same session as the cookie of the browser', () => {
    expect(find()).toEqual({ sessionId: session.sessionId, userId })
    expect(findActiveAccountSession(session)).toBeDefined()
  })

  it('finds no session of another account and none that never was', () => {
    expect(findActiveAccountSessionById(session.sessionId, 'someone-else')).toBeUndefined()
    expect(findActiveAccountSessionById('5f2c8d1e-7a3b-4c4d-8e5f-6a7b8c9d0e1f', userId)).toBeUndefined()
  })

  it.each([
    ['a disabled account', 'disabled = 1'],
    ['an account that must change its password', 'password_change_required = 1'],
    ['a session from before the account changed', 'session_version = session_version + 1']
  ])('refuses %s', (_name, assignment) => {
    change(assignment)
    expect(find()).toBeUndefined()
  })

  it('refuses a session that was signed out', () => {
    getDatabase().prepare('DELETE FROM account_sessions WHERE id = ?').run(session.sessionId)
    expect(find()).toBeUndefined()
  })

  it('refuses a session past its lifetime', () => {
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 366 * 86_400_000 })
    expect(find()).toBeUndefined()
  })

  it('refuses a session idle for longer than the policy allows', () => {
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 2 * 3_600_000 })
    expect(find()).toBeDefined()
    updateAccountPolicy(policy => ({ ...policy, sessionIdleTimeoutHours: 1 }))
    expect(find()).toBeUndefined()
  })

  it('does not count as activity', () => {
    const active = () => [findActiveAccountSession(session)?.lastActiveAt, readAccountActivity([userId]).get(userId)]
    const before = active()
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 3_600_000 })
    find()
    expect(active()).toEqual(before)
  })
})
