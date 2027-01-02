import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { recordAuditEvent } from '@/server/audit/events'
import { authenticateAssistant } from '@/server/auth/assistants'
import { getCurrentSessionIdentity, getCurrentUser } from '@/server/auth/authorization'
import { withOperationActor } from '@/server/auth/operation-actor'
import { userService } from '@/server/auth/user'
import { findAssistant, listAssistants, readLimitsOfAssistant } from '@/server/persistence/assistants-repository'
import { getDatabase, resetDatabaseForTests } from '@/server/persistence/database'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { fullAssistantAccess } from '@/shared/model/settings/assistant-access'
import { assistantRuleIds, rulesOfPreset } from '@/shared/model/settings/assistant-rules'
import { completeTestAdministratorSetup, createTestSessionIdentity } from '@/test/test-administrator'
import {
  changeAssistantAction,
  connectAssistantAction,
  disconnectAssistantAction,
  renewAssistantAction
} from './assistant-actions'
import type { ActionResult } from '@/shared/actions/action-result'
import type { ConnectAssistantInput } from '@/shared/contracts/assistant'

vi.mock('@/server/audit/events', () => ({ recordAuditEvent: vi.fn() }))
vi.mock('@/server/auth/authorization', async original => ({
  ...(await original<object>()),
  getCurrentUser: vi.fn(),
  getCurrentSessionIdentity: vi.fn()
}))
vi.mock('@/server/users/revoke-viewer-sessions', () => ({ revokeViewerSessionsForUsers: vi.fn() }))

const input: ConnectAssistantInput = { name: 'Claude', tool: 'claudeCode', access: null, expiryDays: 7 }
const gone = { ok: false, error: { code: 'not_found' } }

describe('connecting and changing AI assistants', () => {
  let directory: string
  let administrator: Awaited<ReturnType<typeof completeTestAdministratorSetup>>
  let anna: Awaited<ReturnType<typeof userService.completeRequiredPasswordChange>>

  const entries = () => vi.mocked(recordAuditEvent).mock.calls.map(([{ action, details }]) => ({ action, details }))
  const signIn = async (who: 'anna' | 'administrator') => {
    const user = who === 'anna' ? anna : await userService.getUserById('admin')
    vi.mocked(getCurrentUser).mockResolvedValue(user as Awaited<ReturnType<typeof getCurrentUser>>)
    vi.mocked(getCurrentSessionIdentity).mockResolvedValue(
      who === 'anna' ? createTestSessionIdentity(anna) : administrator.identity
    )
  }
  const connect = async (change: Partial<ConnectAssistantInput> = {}) =>
    unwrapActionResult(await connectAssistantAction({ ...input, ...change }))
  const accessOf = (id: string) => findAssistant(id)?.assistant.access

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'rebroid-assistant-actions-'))
    vi.stubEnv('WEB_DATABASE_PATH', join(directory, 'web.sqlite'))
    vi.stubEnv('INITIAL_ADMIN_PASSWORD', 'initial-admin-password')
    administrator = await completeTestAdministratorSetup()
    const group = await userService.createGroup(
      { name: 'Assistants', permissions: { 'api-tokens:manage': true } },
      administrator
    )
    const { id } = await userService.createUser(
      { username: 'anna', password: 'original-password', groupIds: [group.id] },
      administrator
    )
    anna = await userService.completeRequiredPasswordChange(id, 'original-password', 'replacement-password')
    await signIn('anna')
    vi.mocked(recordAuditEvent).mockClear()
  })

  afterEach(async () => {
    resetDatabaseForTests()
    vi.unstubAllEnvs()
    await rm(directory, { recursive: true, force: true })
  })

  it('records what an assistant was given, and never its token', async () => {
    const look = { assistantRules: rulesOfPreset('look'), shell: 'off' as const }
    const { assistant, credential } = await connect({ access: look })
    expect(accessOf(assistant.id)).toEqual(look)
    const renewed = unwrapActionResult(await renewAssistantAction(assistant.id, 30))
    expect(accessOf(assistant.id)).toEqual(look)
    expect(entries()).toEqual([
      {
        action: 'auth.assistant.connect',
        details: {
          tool: 'claudeCode',
          expiresAt: assistant.expiresAt,
          allowed: assistantRuleIds.filter(id => look.assistantRules[id]),
          shell: 'off'
        }
      },
      { action: 'auth.assistant.renew', details: { expiresAt: renewed.assistant.expiresAt } }
    ])
    const recorded = JSON.stringify(vi.mocked(recordAuditEvent).mock.calls)
    expect(recorded).not.toContain(credential)
    expect(recorded).not.toContain(renewed.credential)
  })

  it('puts a change on top of what another page saved', async () => {
    const { id } = (await connect()).assistant
    await changeAssistantAction(id, { assistantRules: { 'vm.delete': false } })
    await changeAssistantAction(id, { assistantRules: { 'apk.upload': false }, shell: 'off' })
    expect(accessOf(id)).toEqual({
      assistantRules: { ...fullAssistantAccess.assistantRules, 'vm.delete': false, 'apk.upload': false },
      shell: 'off'
    })
    await changeAssistantAction(id, { name: 'Laptop' })
    // Nothing changes, so there is nothing to record.
    await changeAssistantAction(id, { shell: 'off' })
    // With everything on again, it follows the administrator also where a later version adds something.
    await changeAssistantAction(id, { assistantRules: { 'vm.delete': true, 'apk.upload': true }, shell: 'any' })
    expect(accessOf(id)).toBeNull()
    expect(entries().slice(1)).toEqual([
      { action: 'auth.assistant.update', details: { blocked: ['vm.delete'] } },
      { action: 'auth.assistant.update', details: { blocked: ['apk.upload'], shell: 'off' } },
      { action: 'auth.assistant.update', details: { previousName: 'Claude' } },
      { action: 'auth.assistant.update', details: { allowed: ['vm.delete', 'apk.upload'], shell: 'any' } }
    ])
  })

  it('leaves off what a stored row does not know', async () => {
    const { id } = (await connect()).assistant
    getDatabase()
      .prepare('UPDATE assistants SET access_json = ?')
      .run(JSON.stringify({ assistantRules: { 'vm.read': true, 'vm.start': 'yes' }, shell: 'root' }))
    const access = accessOf(id)!
    expect(access.shell).toBe('off')
    expect(assistantRuleIds.filter(rule => access.assistantRules[rule])).toEqual(['vm.read'])
  })

  it('lets an administrator disconnect the assistant of somebody else, but not change or renew it', async () => {
    const { id } = (await connect()).assistant
    await signIn('administrator')
    await expect(changeAssistantAction(id, { shell: 'off' })).resolves.toMatchObject(gone)
    await expect(renewAssistantAction(id, 7)).resolves.toMatchObject(gone)
    const own = (await connect()).assistant
    vi.mocked(recordAuditEvent).mockClear()
    await expect(disconnectAssistantAction(id)).resolves.toMatchObject({ ok: true })
    expect(entries()).toEqual([{ action: 'auth.assistant.disconnect', details: { ownerId: anna.id } }])
    expect(listAssistants(anna.id)).toEqual([])
    // What it changed last still keeps to what it was allowed.
    expect(readLimitsOfAssistant(anna.id, id)).toEqual({ name: 'Claude', access: null })
    await signIn('anna')
    await expect(disconnectAssistantAction(own.id)).resolves.toMatchObject(gone)
    expect(listAssistants('admin')).toHaveLength(1)
  })

  it('never obeys an assistant, not even one of an administrator whose browser is signed in', async () => {
    await signIn('administrator')
    const { assistant, credential } = await connect({
      access: { assistantRules: rulesOfPreset('look'), shell: 'off' }
    })
    const actor = authenticateAssistant(
      new Request('https://rebroid.test/api/mcp', { headers: { authorization: `Bearer ${credential}` } })
    )
    const attempts: Array<() => Promise<ActionResult<unknown>>> = [
      () => changeAssistantAction(assistant.id, { shell: 'any' }),
      () => connectAssistantAction(input),
      () => renewAssistantAction(assistant.id, 90),
      () => disconnectAssistantAction(assistant.id)
    ]
    for (const act of attempts)
      await expect(withOperationActor(actor, act)).resolves.toMatchObject({ ok: false, error: { code: 'forbidden' } })
    expect(listAssistants('admin')).toHaveLength(1)
    expect(accessOf(assistant.id)?.shell).toBe('off')
  })

  it('forgets the assistants of an account that is deleted', async () => {
    const { id } = (await connect()).assistant
    await userService.deleteUser(anna.id, administrator)
    expect(readLimitsOfAssistant(anna.id, id)).toBeUndefined()
  })
})
