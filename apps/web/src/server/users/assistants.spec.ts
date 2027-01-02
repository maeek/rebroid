import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { connectAssistant } from '@/server/auth/assistants'
import { getCurrentUser, requireAdmin } from '@/server/auth/authorization'
import { userService } from '@/server/auth/user'
import { resetDatabaseForTests } from '@/server/persistence/database'
import { completeTestAdministratorSetup, createTestSessionIdentity } from '@/test/test-administrator'
import { readEveryAssistant, readOwnAssistant, readOwnAssistants } from './assistants'
import type { AdministratorMutation } from '@/server/auth/user-store'

vi.mock('@/server/auth/authorization', () => ({ getCurrentUser: vi.fn(), requireAdmin: vi.fn() }))
vi.mock('@/server/users/revoke-viewer-sessions', () => ({
  revokeViewerSessionsForUsers: vi.fn().mockResolvedValue(undefined)
}))

let directory: string
let admin: AdministratorMutation

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'rebroid-assistants-'))
  vi.stubEnv('WEB_DATABASE_PATH', join(directory, 'web.sqlite'))
  vi.stubEnv('INITIAL_ADMIN_PASSWORD', 'initial-admin-password')
  admin = await completeTestAdministratorSetup()
})
afterEach(async () => {
  resetDatabaseForTests()
  vi.unstubAllEnvs()
  await rm(directory, { recursive: true, force: true })
})

it('shows a person their own assistants, and an administrator those of everybody', async () => {
  const group = await userService.createGroup({ name: 'Assistants', permissions: { 'api-tokens:manage': true } }, admin)
  const created = await userService.createUser(
    { username: 'anna', name: 'Anna', password: 'temporary-password', groupIds: [group.id] },
    admin
  )
  const anna = await userService.completeRequiredPasswordChange(
    created.id,
    'temporary-password',
    'replacement-password'
  )
  const connect = (identity: AdministratorMutation['identity'], name: string) =>
    connectAssistant(identity, { name, tool: 'codex', access: null, expiryDays: 7 })
  const codex = connect(createTestSessionIdentity(anna), 'Codex')
  const claude = connect(admin.identity, 'Claude')

  vi.mocked(getCurrentUser).mockResolvedValue({ id: anna.id } as Awaited<ReturnType<typeof getCurrentUser>>)
  expect(await readOwnAssistants()).toEqual([codex.assistant])
  expect(await readOwnAssistant(codex.assistant.id)).toEqual(codex.assistant)
  expect(await readOwnAssistant(claude.assistant.id)).toBeNull()

  const everyone = await readEveryAssistant()
  expect(everyone.map(({ name, owner }) => [name, owner.id])).toEqual([
    ['Claude', 'admin'],
    ['Codex', anna.id]
  ])
  expect(everyone[1].owner.name).toBe('Anna')

  vi.mocked(requireAdmin).mockRejectedValueOnce(new Error('refused'))
  await expect(readEveryAssistant()).rejects.toThrow('refused')
})
