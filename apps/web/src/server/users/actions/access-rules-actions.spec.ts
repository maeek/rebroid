import { beforeEach, describe, expect, it, vi } from 'vitest'
import { recordAuditEvent } from '@/server/audit/events'
import { requireAdmin } from '@/server/auth/authorization'
import { writeAccessRules } from '@/server/persistence/access-rules-repository'
import { defaultAccessRules } from '@/shared/model/settings/access-rules'
import { saveAccessRulesAction } from './access-rules-actions'

vi.mock('@/server/audit/events', () => ({ recordAuditEvent: vi.fn() }))
vi.mock('@/server/auth/authorization', () => ({ requireAdmin: vi.fn() }))
vi.mock('@/server/persistence/access-rules-repository', () => ({ writeAccessRules: vi.fn() }))

const rules = { ...defaultAccessRules, dockerContainers: true }

describe('saving the access rules', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(requireAdmin).mockResolvedValue({ id: 'admin', username: 'admin' } as never)
  })

  it('stores what an administrator chose and records it', async () => {
    await expect(saveAccessRulesAction(rules)).resolves.toMatchObject({ ok: true })
    expect(writeAccessRules).toHaveBeenCalledWith(rules)
    expect(recordAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({ actorUserId: 'admin', action: 'settings.access_rules.update', details: rules })
    )
  })
})
