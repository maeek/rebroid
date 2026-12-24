import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { orchestratorSecretHeader, workspaceAuthorizationHeaders } from '@rebroid/core/access/headers'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { userService } from '@/server/auth/user'
import { loadFeatureFlags } from '@/server/orchestrator/features'
import { readAccountActivity, updateAccountPolicy } from '@/server/persistence/account-policy-repository'
import { deleteAccountSession, listActiveAccountSessions } from '@/server/persistence/account-sessions-repository'
import { getDatabase, resetDatabaseForTests } from '@/server/persistence/database'
import { enqueueWebMaintenance } from '@/server/persistence/web-maintenance-repository'
import { createViewerRevocationJob } from '@/server/users/viewer-revocation-job'
import { completeTestAdministratorSetup, createTestSessionIdentity } from '@/test/test-administrator'
import { GET } from './route'
import type { AdministratorMutation } from '@/server/auth/user-store'
import type { FeatureFlagManifest } from '@/shared/contracts/feature-flags'
import type { PermissionMap } from '@/shared/permissions/permissions'

vi.mock('@/server/orchestrator/features', () => ({ loadFeatureFlags: vi.fn() }))
vi.mock('@/server/users/revoke-viewer-sessions', () => ({
  revokeViewerSessionsForUsers: vi.fn().mockResolvedValue(undefined)
}))

const secret = 'test-shared-secret'
const workspaceId = 'a0000000-0000-4000-8000-000000000002'
const watching: PermissionMap = { 'container-workspaces:view': true, 'container-workspaces:open': true }
const features = (effective: boolean) =>
  ({ features: [{ key: 'feature.container-workspaces', effective }] }) as unknown as FeatureFlagManifest

describe('container workspace authorization', () => {
  let directory: string
  let admin: AdministratorMutation
  let userId: string
  let sessionId: string

  const ask = (headers: Record<string, string | undefined> = {}) => {
    const all: Record<string, string | undefined> = {
      [orchestratorSecretHeader]: secret,
      [workspaceAuthorizationHeaders.user]: userId,
      [workspaceAuthorizationHeaders.accountSession]: sessionId,
      [workspaceAuthorizationHeaders.workspace]: workspaceId,
      ...headers
    }
    const sent = Object.entries(all).filter((entry): entry is [string, string] => entry[1] !== undefined)
    return GET(new Request('http://web/api/internal/container-workspaces/authorize', { headers: sent }))
  }

  /** An account with these permissions only, signed in once. */
  const signIn = async (permissions: PermissionMap) => {
    const group = await userService.createGroup({ name: 'Containers', permissions }, admin)
    const created = await userService.createUser(
      { username: 'member', password: 'temporary-password', groupIds: [group.id] },
      admin
    )
    const user = await userService.completeRequiredPasswordChange(
      created.id,
      'temporary-password',
      'replacement-password'
    )
    userId = user.id
    sessionId = createTestSessionIdentity(user).sessionId
  }

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'rebroid-workspace-authorization-'))
    vi.stubEnv('WEB_DATABASE_PATH', join(directory, 'web.sqlite'))
    vi.stubEnv('INITIAL_ADMIN_PASSWORD', 'initial-admin-password')
    vi.stubEnv('ORCHESTRATOR_SHARED_SECRET', secret)
    vi.mocked(loadFeatureFlags).mockResolvedValue(features(true))
    admin = await completeTestAdministratorSetup()
    await signIn(watching)
  })

  afterEach(async () => {
    vi.useRealTimers()
    vi.restoreAllMocks()
    resetDatabaseForTests()
    vi.unstubAllEnvs()
    await rm(directory, { recursive: true, force: true })
  })

  it.each([
    ['without the shared secret', undefined],
    ['with a wrong one', 'another-shared-key']
  ])('answers 401 %s, before it reads anything', async (_name, value) => {
    const read = vi.spyOn(userService, 'getUserById')
    expect((await ask({ [orchestratorSecretHeader]: value })).status).toBe(401)
    expect(read).not.toHaveBeenCalled()
  })

  it.each([
    ['no user', { [workspaceAuthorizationHeaders.user]: undefined }],
    ['no session', { [workspaceAuthorizationHeaders.accountSession]: undefined }],
    ['a session that is not a UUID', { [workspaceAuthorizationHeaders.accountSession]: 'current' }],
    ['no workspace', { [workspaceAuthorizationHeaders.workspace]: undefined }],
    ['a workspace that is not a UUID', { [workspaceAuthorizationHeaders.workspace]: 'browser' }]
  ])('answers 400 with %s', async (_name, headers) => {
    expect((await ask(headers)).status).toBe(400)
  })

  it('names the account, its session and what it may do, with nothing cached', async () => {
    const response = await ask()
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(await response.json()).toEqual({ userId, accountSessionId: sessionId, rights: { control: false } })
  })

  it('answers control to an account that has it, and to an administrator', async () => {
    const group = await userService.createGroup(
      { name: 'Control', permissions: { ...watching, 'container-workspaces:control': true } },
      admin
    )
    await userService.updateUser(userId, { groupIds: [group.id] }, admin)
    sessionId = createTestSessionIdentity((await userService.getUserById(userId))!).sessionId
    expect(await (await ask()).json()).toMatchObject({ rights: { control: true } })

    userId = admin.identity.userId
    sessionId = admin.identity.sessionId
    expect(await (await ask()).json()).toMatchObject({ userId, rights: { control: true } })
  })

  it('refuses an account without the permission to open a screen', async () => {
    const group = await userService.createGroup(
      { name: 'Viewers', permissions: { 'container-workspaces:view': true, 'container-workspaces:control': true } },
      admin
    )
    await userService.updateUser(userId, { groupIds: [group.id] }, admin)
    sessionId = createTestSessionIdentity((await userService.getUserById(userId))!).sessionId
    expect((await ask()).status).toBe(403)
  })

  it('refuses an account that does not exist, and the session of another account', async () => {
    expect((await ask({ [workspaceAuthorizationHeaders.user]: 'someone-else' })).status).toBe(403)
    expect((await ask({ [workspaceAuthorizationHeaders.accountSession]: admin.identity.sessionId })).status).toBe(403)
  })

  it('refuses a session that was signed out while another one of the account goes on', async () => {
    createTestSessionIdentity((await userService.getUserById(userId))!)
    deleteAccountSession(userId, sessionId)
    expect(listActiveAccountSessions(userId)).toHaveLength(1)
    expect((await ask()).status).toBe(403)
  })

  it('refuses a session idle for longer than the policy allows', async () => {
    updateAccountPolicy(policy => ({ ...policy, sessionIdleTimeoutHours: 1 }))
    expect((await ask()).status).toBe(200)
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 2 * 3_600_000 })
    expect((await ask()).status).toBe(403)
  })

  it.each([
    ['a disabled account', 'disabled = 1'],
    ['an account that must change its password', 'password_change_required = 1']
  ])('refuses %s', async (_name, assignment) => {
    getDatabase().prepare(`UPDATE users SET ${assignment} WHERE id = ?`).run(userId)
    expect((await ask()).status).toBe(403)
  })

  it('refuses an account past the deadline for two-factor authentication', async () => {
    updateAccountPolicy(policy => ({ ...policy, mfaRequirement: 'everyone', mfaGraceDays: 0, mfaRequiredSince: 0 }))
    expect((await ask()).status).toBe(403)
  })

  it('refuses an account whose streams are being revoked', async () => {
    enqueueWebMaintenance(createViewerRevocationJob([userId]))
    expect((await ask()).status).toBe(403)
  })

  it('refuses while the feature is off, and answers 503 while nobody knows', async () => {
    vi.mocked(loadFeatureFlags).mockResolvedValue(features(false))
    expect((await ask()).status).toBe(403)
    vi.mocked(loadFeatureFlags).mockResolvedValue(null)
    expect((await ask()).status).toBe(503)
  })

  // Next.js answers 500 for what a route throws, which the orchestrator takes as no answer.
  it('throws when the account cannot be read, instead of refusing', async () => {
    const failure = new Error('database is locked')
    vi.spyOn(userService, 'getUserById').mockRejectedValue(failure)
    await expect(ask()).rejects.toBe(failure)
  })

  it.each(['account_sessions', 'web_maintenance_jobs'])('throws when %s cannot be read', async table => {
    getDatabase().exec(`ALTER TABLE ${table} RENAME TO ${table}_unreadable`)
    await expect(ask()).rejects.toThrow()
  })

  it('does not count as activity of the account', async () => {
    const before = readAccountActivity([userId]).get(userId)
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 3_600_000 })
    expect((await ask()).status).toBe(200)
    expect(readAccountActivity([userId]).get(userId)).toBe(before)
  })
})
