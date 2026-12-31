import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { updateAccountPolicy } from '@/server/persistence/account-policy-repository'
import { resetDatabaseForTests } from '@/server/persistence/database'
import { normalizeStoredAccountPolicy, type AccountPolicyInput } from '@/shared/model/settings/account-policy'
import { completeTestAdministratorSetup, createTestSessionIdentity } from '@/test/test-administrator'
import { disableInactiveAccounts } from './account-inactivity'
import { mfaSetupRequired } from './account-policy'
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
