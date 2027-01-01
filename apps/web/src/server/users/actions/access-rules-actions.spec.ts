import { beforeEach, describe, expect, it, vi } from 'vitest'
import { recordAuditEvent } from '@/server/audit/events'
import { requireAdmin } from '@/server/auth/authorization'
import { readAccessRules, writeAccessRules } from '@/server/persistence/access-rules-repository'
import { defaultAccessRules } from '@/shared/model/settings/access-rules'
import { withAssistantRule } from '@/shared/model/settings/assistant-rules'
import { saveAccessRulesAction } from './access-rules-actions'

vi.mock('@/server/audit/events', () => ({ recordAuditEvent: vi.fn() }))
vi.mock('@/server/auth/authorization', () => ({ requireAdmin: vi.fn() }))
vi.mock('@/server/persistence/access-rules-repository', () => ({ readAccessRules: vi.fn(), writeAccessRules: vi.fn() }))

describe('saving the access rules', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(requireAdmin).mockResolvedValue({ id: 'admin', username: 'admin' } as never)
    vi.mocked(readAccessRules).mockReturnValue({ ...defaultAccessRules, androidCommands: ['getprop'] })
  })

  it('keeps the rules that it is not given, and records what changed', async () => {
    const assistantRules = {
      ...withAssistantRule(defaultAccessRules.assistantRules, 'docker.power', true),
      'vm.delete': false
    }
    await expect(saveAccessRulesAction({ assistantRules, shell: 'any' })).resolves.toMatchObject({ ok: true })
    expect(writeAccessRules).toHaveBeenCalledWith({
      ...defaultAccessRules,
      androidCommands: ['getprop'],
      assistantRules,
      shell: 'any'
    })
    expect(recordAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        actorUserId: 'admin',
        action: 'settings.access_rules.update',
        details: { shell: 'any', allowed: ['docker.read', 'docker.power'], blocked: ['vm.delete'] }
      })
    )
  })

  it('takes no incomplete set of rules', async () => {
    await expect(saveAccessRulesAction({ assistantRules: { 'vm.read': true } } as never)).resolves.toMatchObject({
      ok: false
    })
    expect(writeAccessRules).not.toHaveBeenCalled()
  })
})
