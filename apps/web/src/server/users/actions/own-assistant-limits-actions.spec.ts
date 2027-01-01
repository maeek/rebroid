import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { recordAuditEvent } from '@/server/audit/events'
import { authenticateApiToken, issueApiToken } from '@/server/auth/api-tokens'
import { getCurrentUser } from '@/server/auth/authorization'
import { withOperationActor } from '@/server/auth/operation-actor'
import { userService } from '@/server/auth/user'
import { getDatabase, resetDatabaseForTests } from '@/server/persistence/database'
import { readOwnAssistantLimits } from '@/server/persistence/own-assistant-limits-repository'
import { assistantRuleIds } from '@/shared/model/settings/assistant-rules'
import { unlimitedOwnAssistants } from '@/shared/model/settings/own-assistant-limits'
import { completeTestAdministratorSetup } from '@/test/test-administrator'
import { saveOwnAssistantLimitsAction } from './own-assistant-limits-actions'

vi.mock('@/server/audit/events', () => ({ recordAuditEvent: vi.fn() }))
vi.mock('@/server/auth/authorization', async original => ({
  ...(await original<object>()),
  getCurrentUser: vi.fn()
}))
vi.mock('@/server/users/revoke-viewer-sessions', () => ({ revokeViewerSessionsForUsers: vi.fn() }))

describe('the limits of a person for their own assistants', () => {
  let directory: string
  let administrator: Awaited<ReturnType<typeof completeTestAdministratorSetup>>
  let userId: string

  const entries = () => vi.mocked(recordAuditEvent).mock.calls.map(([{ action, details }]) => ({ action, details }))

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'rebroid-own-limits-'))
    vi.stubEnv('WEB_DATABASE_PATH', join(directory, 'web.sqlite'))
    vi.stubEnv('INITIAL_ADMIN_PASSWORD', 'initial-admin-password')
    administrator = await completeTestAdministratorSetup()
    const user = await userService.createUser({ username: 'anna', password: 'original-password' }, administrator)
    userId = user.id
    vi.mocked(getCurrentUser).mockResolvedValue(user)
    vi.mocked(recordAuditEvent).mockClear()
  })

  afterEach(async () => {
    resetDatabaseForTests()
    vi.unstubAllEnvs()
    await rm(directory, { recursive: true, force: true })
  })

  it('start at none, keep what a change does not name, and end when nothing is limited', async () => {
    expect(readOwnAssistantLimits(userId)).toBeNull()
    await saveOwnAssistantLimitsAction({ assistantRules: { 'vm.delete': false } })
    const limits = {
      shell: 'off',
      assistantRules: { ...unlimitedOwnAssistants.assistantRules, 'vm.delete': false, 'apk.upload': false }
    }
    await expect(
      saveOwnAssistantLimitsAction({ shell: 'off', assistantRules: { 'apk.upload': false } })
    ).resolves.toMatchObject({ ok: true, data: limits })
    expect(readOwnAssistantLimits(userId)).toEqual(limits)
    expect(readOwnAssistantLimits('admin')).toBeNull()
    // A page that was opened before the other rule was turned off names only its own, which leaves the other off.
    await saveOwnAssistantLimitsAction({ shell: 'any', assistantRules: { 'vm.delete': true } })
    expect(readOwnAssistantLimits(userId)?.assistantRules['apk.upload']).toBe(false)
    await expect(saveOwnAssistantLimitsAction({ assistantRules: { 'apk.upload': true } })).resolves.toMatchObject({
      ok: true,
      data: null
    })
    expect(readOwnAssistantLimits(userId)).toBeNull()
    // Nothing changes, so there is nothing to record.
    await saveOwnAssistantLimitsAction({ shell: 'any' })
    expect(entries()).toEqual([
      { action: 'settings.own_assistant_limits.update', details: { blocked: ['vm.delete'] } },
      { action: 'settings.own_assistant_limits.update', details: { blocked: ['apk.upload'], shell: 'off' } },
      { action: 'settings.own_assistant_limits.update', details: { allowed: ['vm.delete'], shell: 'any' } },
      { action: 'settings.own_assistant_limits.remove', details: { allowed: ['apk.upload'] } }
    ])
  })

  it('leave off what a stored row does not know', async () => {
    await saveOwnAssistantLimitsAction({ shell: 'listed' })
    getDatabase()
      .prepare('UPDATE own_assistant_limits SET limits_json = ?')
      .run(JSON.stringify({ assistantRules: { 'vm.read': true, 'vm.start': 'yes' }, shell: 'root' }))
    const limits = readOwnAssistantLimits(userId)!
    expect(limits.shell).toBe('off')
    expect(assistantRuleIds.filter(id => limits.assistantRules[id])).toEqual(['vm.read'])
  })

  it('never change for an API token, not even one of an administrator whose browser is signed in', async () => {
    await saveOwnAssistantLimitsAction({ assistantRules: { 'vm.delete': false } })
    const { credential } = issueApiToken(administrator.identity, {
      name: 'Claude',
      scopes: ['machines:control', 'platform:manage'],
      expiryDays: 7
    })
    const actor = authenticateApiToken(
      new Request('https://rebroid.test/api/mcp', { headers: { authorization: `Bearer ${credential}` } }),
      'machines:control'
    )
    await expect(
      withOperationActor(actor, () => saveOwnAssistantLimitsAction({ assistantRules: { 'vm.delete': true } }))
    ).resolves.toMatchObject({ ok: false, error: { code: 'forbidden' } })
    expect(readOwnAssistantLimits(userId)?.assistantRules['vm.delete']).toBe(false)
  })

  it('go with the account', async () => {
    await saveOwnAssistantLimitsAction({ shell: 'off' })
    await userService.deleteUser(userId, administrator)
    expect(readOwnAssistantLimits(userId)).toBeNull()
  })
})
