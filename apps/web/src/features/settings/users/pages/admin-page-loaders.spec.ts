import { beforeEach, describe, expect, it, vi } from 'vitest'
import { isCurrentAccountSession } from '@/server/auth/account-sessions'
import { getServerAuthSession } from '@/server/auth/auth'
import { userService } from '@/server/auth/user'
import { readUsersFile } from '@/server/auth/user-store'
import { readGroupById } from '@/server/persistence/users-repository'
import { getWebSettings } from '@/server/web-settings/store'
import { unlimitedQuota } from '@/shared/permissions/permissions'
import { getGroupDetailPageData } from './group-detail/page-data.server'
import { getGroupsListPageData } from './groups-list/page-data.server'
import { getUsersListPageData } from './users-list/page-data.server'
import type { PublicUser, UserGroup } from '@/shared/contracts/auth-user'

vi.mock('next/headers', () => ({
  headers: () => Promise.resolve(new Headers({ 'x-console-return-to': '/admin/security/users' }))
}))
vi.mock('@/server/auth/account-sessions', () => ({ isCurrentAccountSession: vi.fn() }))
vi.mock('@/server/auth/auth', () => ({ getServerAuthSession: vi.fn() }))
vi.mock('@/server/auth/user', () => ({
  userService: { getUserById: vi.fn(), listGroups: vi.fn() }
}))
vi.mock('@/server/auth/user-store', () => ({ readUsersFile: vi.fn() }))
vi.mock('@/server/persistence/users-repository', () => ({
  countGroupMembers: () => ({ 'group-1': 2 }),
  readGroupById: vi.fn()
}))
vi.mock('@/server/web-settings/store', () => ({ getWebSettings: vi.fn() }))
vi.mock('@/server/persistence/account-policy-repository', async () => {
  const { normalizeStoredAccountPolicy } = await import('@/shared/model/settings/account-policy')
  return {
    readAccountPolicy: () =>
      normalizeStoredAccountPolicy({ defaultGroupIds: ['group-1', 'deleted-group'], newUsersChangePassword: false })
  }
})

const timestamp = '2026-01-01T00:00:00Z'
const account: PublicUser = {
  id: 'account-1',
  username: 'viewer',
  name: 'Viewer',
  isPlatformAdmin: false,
  groupIds: [],
  disabled: false,
  passwordChangeRequired: false,
  mfaEnabled: false,
  sessionVersion: 1,
  avatarDataUrl: null,
  accentColor: 'blue',
  locale: 'en',
  localeSource: 'default',
  effectivePermissions: {},
  effectiveQuotas: unlimitedQuota,
  createdAt: timestamp,
  updatedAt: timestamp
}
const session = {
  user: { id: account.id, sessionVersion: account.sessionVersion, sessionId: 'session-1', authEpoch: 'epoch-1' },
  expires: '2099-01-01T00:00:00Z'
}
const group: UserGroup = {
  id: 'group-1',
  name: 'Private group',
  description: '',
  permissions: {},
  quotas: unlimitedQuota,
  createdAt: timestamp,
  updatedAt: timestamp
}
const protectedAccount = { ...account, id: 'account-2', username: 'private-account' }

const listEntry = {
  id: protectedAccount.id,
  username: protectedAccount.username,
  name: protectedAccount.name,
  avatarDataUrl: null,
  groupIds: [group.id],
  disabled: false,
  passwordChangeRequired: false,
  mfaEnabled: true
}

const loaders = [
  [
    'users list',
    getUsersListPageData,
    {
      currentUserId: account.id,
      users: [listEntry],
      groups: [{ id: group.id, name: group.name, description: group.description }],
      newUserPolicy: {
        passwordMinimumLength: 12,
        defaultGroupIds: [group.id],
        passwordChangeRequired: false,
        defaultLocale: 'pl'
      }
    }
  ],
  ['groups list', getGroupsListPageData, { groups: [group], memberCounts: { 'group-1': 2 } }],
  ['group detail', () => getGroupDetailPageData(group.id), { group, memberCount: 2 }]
] as const

describe.each(loaders)('administrative %s loader', (_name, load, expected) => {
  beforeEach(() => {
    vi.mocked(getServerAuthSession).mockResolvedValue(session)
    vi.mocked(isCurrentAccountSession).mockReturnValue(true)
    vi.mocked(userService.getUserById).mockResolvedValue(account)
    vi.mocked(readUsersFile).mockResolvedValue({
      users: [
        {
          ...protectedAccount,
          groupIds: ['missing', group.id],
          passwordHash: 'private-hash',
          mfaSecretEncrypted: 'private-secret',
          mfaRecoveryCodeHashes: ['private-recovery']
        }
      ],
      groups: [group]
    })
    vi.mocked(userService.listGroups).mockResolvedValue([group])
    vi.mocked(readGroupById).mockImplementation(id => (id === group.id ? group : undefined))
    vi.mocked(getWebSettings).mockResolvedValue({
      passwordMinimumLength: 12,
      defaultLocale: 'pl'
    } as Awaited<ReturnType<typeof getWebSettings>>)
  })

  it.each([
    ['a caller without a session', null, '/login?returnTo=%2Fadmin%2Fsecurity%2Fusers'],
    ['a non-administrator', session, '/machines']
  ] as const)('redirects %s before reading protected data', async (_caller, callerSession, path) => {
    vi.mocked(getServerAuthSession).mockResolvedValue(callerSession)

    await expect(load()).rejects.toHaveProperty('digest', expect.stringContaining(`;${path};`))
    expect(readUsersFile).not.toHaveBeenCalled()
    expect(userService.listGroups).not.toHaveBeenCalled()
    expect(readGroupById).not.toHaveBeenCalled()
    expect(getWebSettings).not.toHaveBeenCalled()
  })

  it('returns page data to a current administrator', async () => {
    vi.mocked(userService.getUserById).mockResolvedValue({ ...account, isPlatformAdmin: true })

    await expect(load()).resolves.toEqual(expected)
  })
})
