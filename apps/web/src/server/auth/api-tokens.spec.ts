import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { updateAccountPolicy } from '@/server/persistence/account-policy-repository'
import { listPersonalApiTokens } from '@/server/persistence/api-tokens-repository'
import { getDatabase, resetDatabaseForTests } from '@/server/persistence/database'
import { completeTestAdministratorSetup, createTestSessionIdentity } from '@/test/test-administrator'
import { authenticateApiToken, issueApiToken, reauthorizeApiToken, revokeApiToken } from './api-tokens'
import { userService } from './user'
import { mutateUsersFile } from './user-store'
import type { AdministratorMutation } from './user-store'

vi.mock('@/server/users/revoke-viewer-sessions', () => ({
  revokeViewerSessionsForUsers: vi.fn().mockResolvedValue(undefined)
}))

const input = { name: 'Nightly jobs', scopes: ['runs:read' as const], expiryDays: 7 }
const request = (credential: string) =>
  new Request('https://rebroid.example/api/public/v1/runs', { headers: { authorization: `Bearer ${credential}` } })

describe('personal API tokens', () => {
  let directory: string
  let admin: AdministratorMutation
  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'rebroid-api-token-'))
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

  it('discloses a token once, authenticates the bearer for its scopes, and revokes existing copies', () => {
    const { token, credential } = issueApiToken(admin.identity, input)
    expect(credential).toMatch(/^rba_[A-Za-z0-9_-]{43}$/)
    expect(listPersonalApiTokens('admin')).toEqual([token])
    const stored = getDatabase().prepare('SELECT * FROM api_tokens').get() as Record<string, unknown>
    expect(Object.values(stored)).not.toContain(credential)
    expect(stored.digest).toMatch(/^[a-f0-9]{64}$/)
    const signed = request(credential)
    expect(authenticateApiToken(signed, 'runs:read')).toMatchObject({ tokenId: token.id, ownerUserId: 'admin' })
    expect(listPersonalApiTokens('admin')[0].lastUsedAt).toEqual(expect.any(Number))
    expect(() => authenticateApiToken(signed, 'runs:start')).toThrow()
    expect(() => reauthorizeApiToken('another', token.id, 'runs:read')).toThrow()
    expect(() =>
      authenticateApiToken(
        new Request('https://rebroid.example', { headers: { cookie: `api_token=${credential}` } }),
        'runs:read'
      )
    ).toThrow()
    expect(revokeApiToken(admin.identity, token.id)).toBe(true)
    expect(() => authenticateApiToken(signed, 'runs:read')).toThrow()
    expect(() => reauthorizeApiToken('admin', token.id, 'runs:read')).toThrow()
  })

  it('requires live permission to issue or use tokens and allows the owner to revoke after privilege loss', async () => {
    const user = await userService.createUser({ username: 'operator', password: 'temporary-password' }, admin)
    const member = await userService.completeRequiredPasswordChange(
      user.id,
      'temporary-password',
      'replacement-password'
    )
    const identity = createTestSessionIdentity(member)
    expect(() => issueApiToken(identity, input)).toThrow()
    const group = await userService.createGroup(
      { name: 'Integrators', permissions: { 'api-tokens:manage': true } },
      admin
    )
    await userService.updateUser(member.id, { groupIds: [group.id] }, admin)
    expect(() => issueApiToken(identity, { ...input, scopes: ['groups:write'] })).toThrow()
    expect(() => issueApiToken(identity, { ...input, scopes: ['users:manage-admins'] })).toThrow()
    const { credential, token } = issueApiToken(identity, input)
    expect(listPersonalApiTokens('admin')).toEqual([])
    expect(revokeApiToken(admin.identity, token.id)).toBe(false)
    expect(authenticateApiToken(request(credential), 'runs:read').isPlatformAdmin).toBe(false)
    await userService.updateGroup(group.id, { permissions: { 'api-tokens:manage': false } }, admin)
    expect(() => authenticateApiToken(request(credential), 'runs:read')).toThrow()
    expect(revokeApiToken(identity, token.id)).toBe(true)
  })

  it('stops the token of a disabled account, and a scope that its owner may no longer give', async () => {
    const group = await userService.createGroup(
      { name: 'Integrators', permissions: { 'api-tokens:manage': true } },
      admin
    )
    const { id } = await userService.createUser(
      { username: 'second', password: 'temporary-password', groupIds: ['admins', group.id] },
      admin
    )
    const second = await userService.completeRequiredPasswordChange(id, 'temporary-password', 'replacement-password')
    const scopes = ['runs:read' as const, 'groups:write' as const]
    const signed = request(issueApiToken(createTestSessionIdentity(second), { ...input, scopes }).credential)
    expect(authenticateApiToken(signed, 'groups:write').ownerUserId).toBe(id)

    await userService.updateUser(id, { groupIds: [group.id] }, admin)
    expect(authenticateApiToken(signed, 'runs:read').ownerUserId).toBe(id)
    expect(() => authenticateApiToken(signed, 'groups:write')).toThrow()

    await userService.updateUser(id, { disabled: true }, admin)
    expect(() => authenticateApiToken(signed, 'runs:read')).toThrow()
  })

  it('stops the token of an account that has not set up MFA in time, until it does', async () => {
    const signed = request(issueApiToken(admin.identity, input).credential)
    updateAccountPolicy(policy => ({
      ...policy,
      mfaRequirement: 'everyone',
      mfaGraceDays: 1,
      mfaRequiredSince: Date.now()
    }))
    expect(authenticateApiToken(signed, 'runs:read').ownerUserId).toBe('admin')
    updateAccountPolicy(policy => ({ ...policy, mfaGraceDays: 0 }))
    expect(() => authenticateApiToken(signed, 'runs:read')).toThrow('set up multi-factor authentication')
    await mutateUsersFile(file => {
      file.users.find(user => user.id === 'admin')!.mfaSecretEncrypted = 'sealed'
    })
    expect(authenticateApiToken(signed, 'runs:read').ownerUserId).toBe('admin')
  })

  it('rejects expired tokens and invalidated issuance sessions', () => {
    const { token, credential } = issueApiToken(admin.identity, input)
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(token.expiresAt)
    expect(() => authenticateApiToken(request(credential), 'runs:read')).toThrow()
    expect(() => reauthorizeApiToken('admin', token.id, 'runs:read')).toThrow()
    getDatabase().prepare('DELETE FROM account_sessions').run()
    expect(() => issueApiToken(admin.identity, input)).toThrow()
  })
})
