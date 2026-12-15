import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { updateAccountPolicy } from '@/server/persistence/account-policy-repository'
import { listActiveAccountSessions, revokeAllAccountSessions } from '@/server/persistence/account-sessions-repository'
import { resetDatabaseForTests } from '@/server/persistence/database'
import { createViewerRevocationJob } from '@/server/users/viewer-revocation-job'
import { normalizeStoredAccountPolicy, type AccountPolicyInput } from '@/shared/model/settings/account-policy'
import { defaultUserGroupId } from '@/shared/permissions/effective-access'
import { completeTestAdministratorSetup, createTestSessionIdentity } from '@/test/test-administrator'
import { disableInactiveAccounts } from './account-inactivity'
import { mfaSetupRequired } from './account-policy'
import { checkAccountSession } from './account-sessions'
import { issueApiToken } from './api-tokens'
import { userService } from './user'
import type { AdministratorMutation } from './user-store'

vi.mock('@/server/users/revoke-viewer-sessions', () => ({
  revokeViewerSessionsForUsers: vi.fn().mockResolvedValue(undefined)
}))

const day = 86_400_000
const setPolicy = (policy: Partial<AccountPolicyInput> & { mfaRequiredSince?: number }) =>
  updateAccountPolicy(current => normalizeStoredAccountPolicy({ ...current, ...policy }))

describe('account policy rules', () => {
  let directory: string
  let admin: AdministratorMutation

  const createMember = async (username: string) => {
    const user = await userService.createUser({ username, password: 'temporary-password' }, admin)
    return user.passwordChangeRequired
      ? userService.completeRequiredPasswordChange(user.id, 'temporary-password', 'replacement-password')
      : user
  }

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'rebroid-account-policy-'))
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

  it('creates accounts with the default groups and password change rule', async () => {
    const before = await userService.createUser({ username: 'first', password: 'temporary-password' }, admin)
    expect(before.groupIds).toEqual([defaultUserGroupId])
    expect(before.passwordChangeRequired).toBe(true)

    setPolicy({ defaultGroupIds: [], newUsersChangePassword: false })
    const after = await userService.createUser({ username: 'second', password: 'temporary-password' }, admin)
    expect(after.groupIds).toEqual([])
    expect(after.passwordChangeRequired).toBe(false)
  })

  it('ends the least recently used sessions past the per-user limit', async () => {
    const member = await createMember('member')
    setPolicy({ maxSessionsPerUser: 2 })
    vi.useFakeTimers({ toFake: ['Date'] })
    const first = createTestSessionIdentity(member)
    vi.advanceTimersByTime(1000)
    const second = createTestSessionIdentity(member)
    vi.advanceTimersByTime(1000)
    const third = createTestSessionIdentity(member)
    expect(checkAccountSession(first)).toBeNull()
    expect(checkAccountSession(second)).not.toBeNull()
    expect(checkAccountSession(third)).not.toBeNull()
    expect(listActiveAccountSessions(member.id)).toHaveLength(2)
  })

  it('ends sessions idle longer than the timeout', async () => {
    const member = await createMember('member')
    vi.useFakeTimers({ toFake: ['Date'] })
    const identity = createTestSessionIdentity(member)
    setPolicy({ sessionIdleTimeoutHours: 1 })
    vi.advanceTimersByTime(30 * 60_000)
    expect(checkAccountSession(identity, { recordActivity: true })).not.toBeNull()
    vi.advanceTimersByTime(59 * 60_000)
    expect(checkAccountSession(identity)).not.toBeNull()
    vi.advanceTimersByTime(2 * 60 * 60_000)
    expect(checkAccountSession(identity)).toBeNull()
  })

  it('signs everyone out and lets them sign in again', async () => {
    const member = await createMember('member')
    const memberSession = createTestSessionIdentity(member)
    expect(revokeAllAccountSessions(createViewerRevocationJob([member.id, 'admin']))).toBeGreaterThanOrEqual(2)
    expect(checkAccountSession(memberSession)).toBeNull()
    expect(checkAccountSession(admin.identity)).toBeNull()
    expect(checkAccountSession(createTestSessionIdentity(member))).not.toBeNull()
  })

  it('disables accounts inactive past the limit, never administrators', async () => {
    const member = await createMember('member')
    createTestSessionIdentity(member)
    vi.useFakeTimers({ toFake: ['Date'] })
    setPolicy({ disableInactiveAfterDays: 90 })
    expect(await disableInactiveAccounts(Date.now() + 89 * day)).toEqual([])
    expect(await disableInactiveAccounts(Date.now() + 91 * day)).toEqual([member.id])
    expect((await userService.getUserById(member.id))?.disabled).toBe(true)
    expect((await userService.getUserById('admin'))?.disabled).toBe(false)
  })

  it('requires MFA setup only after the grace period', async () => {
    const member = await createMember('member')
    const start = Date.now()
    setPolicy({ mfaRequirement: 'everyone', mfaGraceDays: 7, mfaRequiredSince: start })
    expect(mfaSetupRequired(member, start + 6 * day)).toBe(false)
    expect(mfaSetupRequired(member, start + 8 * day)).toBe(true)
    expect(mfaSetupRequired({ ...member, mfaEnabled: true }, start + 8 * day)).toBe(false)
  })

  it('refuses token lifetimes past the policy limit and profile photos when users may not change them', async () => {
    setPolicy({ apiTokenMaxExpiryDays: 30, usersEditAvatar: false })
    const token = { name: 'Nightly jobs', scopes: ['runs:read' as const] }
    expect(() => issueApiToken(admin.identity, { ...token, expiryDays: 90 })).toThrow('at most 30 days')
    expect(issueApiToken(admin.identity, { ...token, expiryDays: 30 }).token.name).toBe('Nightly jobs')
    await expect(userService.updateOwnProfile('admin', { avatarDataUrl: null })).rejects.toThrow(
      'manages profile photos'
    )
  })
})
