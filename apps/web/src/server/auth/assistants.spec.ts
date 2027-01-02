import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { GET } from '@/app/api/public/v1/[...segments]/route'
import { disconnectAssistant, listAssistants } from '@/server/persistence/assistants-repository'
import { getDatabase, resetDatabaseForTests } from '@/server/persistence/database'
import { completeTestAdministratorSetup, createTestSessionIdentity } from '@/test/test-administrator'
import { issueApiToken } from './api-tokens'
import { authenticateAssistant, authorizeAssistant, connectAssistant, renewAssistant } from './assistants'
import { userService } from './user'
import type { AdministratorMutation } from './user-store'

vi.mock('@/server/users/revoke-viewer-sessions', () => ({
  revokeViewerSessionsForUsers: vi.fn().mockResolvedValue(undefined)
}))

const input = { name: 'Claude', tool: 'claudeCode' as const, access: null, expiryDays: 7 }
const request = (credential: string, path = '/api/mcp') =>
  new Request(`https://rebroid.test${path}`, { headers: { authorization: `Bearer ${credential}` } })

describe('the token of an AI assistant', () => {
  let directory: string
  let admin: AdministratorMutation
  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'rebroid-assistant-'))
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

  it('is told once, and opens the MCP server until the assistant is disconnected', () => {
    const { assistant, credential } = connectAssistant(admin.identity, input)
    expect(credential).toMatch(/^rbm_[A-Za-z0-9_-]{43}$/)
    const stored = getDatabase().prepare('SELECT * FROM assistants').get() as Record<string, unknown>
    expect(Object.values(stored)).not.toContain(credential)
    expect(authenticateAssistant(request(credential))).toMatchObject({
      tokenId: assistant.id,
      assistant: assistant.id,
      ownerUserId: 'admin'
    })
    expect(listAssistants('admin')[0].lastUsedAt).toEqual(expect.any(Number))
    expect(authorizeAssistant({ id: assistant.id, ownerId: 'another' })).toBeNull()
    disconnectAssistant(assistant.id)
    expect(() => authenticateAssistant(request(credential))).toThrow('needs the token of an AI assistant')
    expect(authorizeAssistant({ id: assistant.id, ownerId: 'admin' })).toBeNull()
  })

  it('opens nothing in the public API, and an API token does not open the MCP server', async () => {
    const { credential } = connectAssistant(admin.identity, input)
    const answer = await GET(request(credential, '/api/public/v1/users'), {
      params: Promise.resolve({ segments: ['users'] })
    })
    expect(answer.status).toBe(403)
    expect(JSON.stringify(await answer.json())).toContain('/api/mcp')
    const script = issueApiToken(admin.identity, { name: 'CI', scopes: ['users:read'], expiryDays: 7 })
    expect(() => authenticateAssistant(request(script.credential))).toThrow('needs the token of an AI assistant')
  })

  it('ends when it is renewed, when it expires and with the rights of its owner', async () => {
    const created = await userService.createUser({ username: 'anna', password: 'temporary-password' }, admin)
    const anna = await userService.completeRequiredPasswordChange(
      created.id,
      'temporary-password',
      'replacement-password'
    )
    const identity = createTestSessionIdentity(anna)
    expect(() => connectAssistant(identity, input)).toThrow()
    const group = await userService.createGroup(
      { name: 'Assistants', permissions: { 'api-tokens:manage': true } },
      admin
    )
    await userService.updateUser(anna.id, { groupIds: [group.id] }, admin)
    const { assistant, credential } = connectAssistant(identity, input)
    expect(renewAssistant(admin.identity, assistant.id, 7)).toBeNull()
    const renewed = renewAssistant(identity, assistant.id, 30)!
    expect(() => authenticateAssistant(request(credential))).toThrow()
    expect(authenticateAssistant(request(renewed.credential)).ownerUserId).toBe(anna.id)

    await userService.updateUser(anna.id, { groupIds: [] }, admin)
    expect(() => authenticateAssistant(request(renewed.credential))).toThrow()
    await userService.updateUser(anna.id, { groupIds: [group.id] }, admin)
    expect(authenticateAssistant(request(renewed.credential)).ownerUserId).toBe(anna.id)
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 31 * 86400_000 })
    expect(() => authenticateAssistant(request(renewed.credential))).toThrow()
    // It stays in the list, to be renewed.
    expect(listAssistants(anna.id)).toHaveLength(1)
  })
})
