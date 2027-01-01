import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { issueApiToken } from '@/server/auth/api-tokens'
import { getCurrentUser, requireAdmin } from '@/server/auth/authorization'
import { userService } from '@/server/auth/user'
import { resetDatabaseForTests } from '@/server/persistence/database'
import { completeTestAdministratorSetup, createTestSessionIdentity } from '@/test/test-administrator'
import { readAssistantTokens, readOwnAssistantTokens } from './assistant-tokens'
import type { AdministratorMutation } from '@/server/auth/user-store'

vi.mock('@/server/auth/authorization', () => ({ getCurrentUser: vi.fn(), requireAdmin: vi.fn() }))
vi.mock('@/server/users/revoke-viewer-sessions', () => ({
  revokeViewerSessionsForUsers: vi.fn().mockResolvedValue(undefined)
}))

let directory: string
let admin: AdministratorMutation

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'rebroid-assistant-tokens-'))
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

it('lists the tokens of assistants of every account with what their owner can do now', async () => {
  const group = await userService.createGroup(
    { name: 'Assistants', permissions: { 'api-tokens:manage': true, 'virtual-machines:view': true } },
    admin
  )
  const created = await userService.createUser(
    { username: 'anna', name: 'Anna', password: 'temporary-password', groupIds: [group.id] },
    admin
  )
  const anna = await userService.completeRequiredPasswordChange(
    created.id,
    'temporary-password',
    'replacement-password'
  )
  const scopes = ['machines:control' as const, 'virtual-machines:use' as const]
  const { token, credential } = issueApiToken(createTestSessionIdentity(anna), {
    name: 'Codex',
    scopes,
    expiryDays: 90
  })
  issueApiToken(admin.identity, { name: 'Nightly jobs', scopes: ['runs:read'], expiryDays: 90 })
  issueApiToken(admin.identity, { name: 'Claude', scopes: ['machines:control'], expiryDays: 7 })

  const tokens = await readAssistantTokens()
  expect(tokens.map(({ name, owner }) => [name, owner.isPlatformAdmin])).toEqual([
    ['Claude', true],
    ['Codex', false]
  ])
  const [, codex] = tokens
  expect(codex).toMatchObject({
    id: token.id,
    scopes,
    expiresAt: token.expiresAt,
    owner: { name: 'Anna', usesTokens: true }
  })
  expect(codex.owner.permissions).toMatchObject({ 'virtual-machines:view': true })
  expect(Object.keys(codex).toSorted()).toEqual(['expiresAt', 'id', 'name', 'owner', 'scopes'])
  expect(JSON.stringify(tokens)).not.toContain(credential)

  vi.mocked(getCurrentUser).mockResolvedValue({ id: anna.id } as Awaited<ReturnType<typeof getCurrentUser>>)
  expect((await readOwnAssistantTokens()).map(({ name }) => name)).toEqual(['Codex'])

  await userService.updateUser(anna.id, { disabled: true }, admin)
  vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 30 * 86400_000 })
  expect((await readAssistantTokens()).map(({ name, owner }) => [name, owner.usesTokens])).toEqual([['Codex', false]])
})

it('is for an administrator at the browser', async () => {
  vi.mocked(requireAdmin).mockRejectedValueOnce(new Error('refused'))
  await expect(readAssistantTokens()).rejects.toThrow('refused')
})
