import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { recordAuditEvent } from '@/server/audit/events'
import { requireAdmin } from '@/server/auth/authorization'
import { readAccessRules, writeAccessRules } from '@/server/persistence/access-rules-repository'
import { resetDatabaseForTests } from '@/server/persistence/database'
import { defaultAccessRules } from '@/shared/model/settings/access-rules'
import { rulesOfPreset } from '@/shared/model/settings/assistant-rules'
import { saveAccessRulesAction } from './access-rules-actions'

vi.mock('@/server/audit/events', () => ({ recordAuditEvent: vi.fn() }))
vi.mock('@/server/auth/authorization', () => ({ requireAdmin: vi.fn() }))

const stored = { ...defaultAccessRules, androidCommands: ['getprop'] }

describe('saving the access rules', () => {
  let directory: string

  beforeEach(async () => {
    vi.clearAllMocks()
    vi.mocked(requireAdmin).mockResolvedValue({ id: 'admin', username: 'admin' } as never)
    directory = await mkdtemp(join(tmpdir(), 'rebroid-access-rules-'))
    vi.stubEnv('WEB_DATABASE_PATH', join(directory, 'web.sqlite'))
    writeAccessRules(stored)
  })

  afterEach(async () => {
    resetDatabaseForTests()
    vi.unstubAllEnvs()
    await rm(directory, { recursive: true, force: true })
  })

  it('keeps what it is not given, also single rules, and records what changed', async () => {
    await saveAccessRulesAction({ assistantRules: { 'vm.delete': false }, shell: 'off' })
    vi.mocked(recordAuditEvent).mockClear()
    const rules = {
      ...stored,
      shell: 'off',
      assistantRules: {
        ...stored.assistantRules,
        'vm.delete': false,
        'screen.clipboard': false,
        'docker.read': true,
        'docker.power': true
      }
    }
    await expect(
      saveAccessRulesAction({
        assistantRules: { 'screen.clipboard': false, 'docker.read': true, 'docker.power': true }
      })
    ).resolves.toMatchObject({ ok: true, data: rules })
    expect(readAccessRules()).toEqual(rules)
    expect(recordAuditEvent).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        actorUserId: 'admin',
        action: 'settings.access_rules.update',
        details: { allowed: ['docker.read', 'docker.power'], blocked: ['screen.clipboard'] }
      })
    )
  })

  it('turns an area off with what somebody else turned on in it', async () => {
    writeAccessRules({ ...stored, assistantRules: rulesOfPreset('everything') })
    await saveAccessRulesAction({ assistantRules: { 'docker.read': false, 'docker.power': false } })
    expect(
      Object.entries(readAccessRules().assistantRules).filter(([id, on]) => id.startsWith('docker.') && on)
    ).toEqual([])
  })

  it('saves single limits for schedules and webhooks, but never what no webhook can do', async () => {
    await expect(
      saveAccessRulesAction({
        scheduleRules: { 'docker.update': true },
        webhookRules: { 'vm.delete': false, 'admin.users': true }
      })
    ).resolves.toMatchObject({ ok: true })
    const { assistantRules, scheduleRules, webhookRules } = readAccessRules()
    expect(assistantRules).toEqual(stored.assistantRules)
    expect(scheduleRules).toEqual({ ...stored.scheduleRules, 'docker.update': true })
    expect(webhookRules).toEqual({ ...stored.webhookRules, 'vm.delete': false })
    expect(recordAuditEvent).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        details: { schedules: { allowed: ['docker.update'] }, webhooks: { blocked: ['vm.delete'] } }
      })
    )
  })

  it('takes no rule that it does not know', async () => {
    await expect(saveAccessRulesAction({ assistantRules: { 'vm.fly': true } } as never)).resolves.toMatchObject({
      ok: false
    })
    expect(readAccessRules()).toEqual(stored)
  })
})
