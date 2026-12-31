import { beforeEach, describe, expect, it, vi } from 'vitest'
import { requireAdmin } from '@/server/auth/authorization'
import { purgeAuditEvents } from '@/server/persistence/audit-repository'
import { purgeAllAuditEventsAction } from './actions'
import { recordAuditEvent } from './events'

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('@/server/auth/authorization', () => ({ requireAdmin: vi.fn() }))
vi.mock('@/server/persistence/audit-repository', () => ({ purgeAuditEvents: vi.fn() }))
vi.mock('@/server/web-settings/store', () => ({ saveWebSettings: vi.fn() }))
vi.mock('./events', () => ({ recordAuditEvent: vi.fn() }))
beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireAdmin).mockResolvedValue({ id: 'admin', username: 'admin', name: 'Operator' } as Awaited<
    ReturnType<typeof requireAdmin>
  >)
})

describe('audit maintenance boundaries', () => {
  it('records the completed purge under the verified administrator', async () => {
    vi.mocked(purgeAuditEvents).mockReturnValue(12)
    expect(await purgeAllAuditEventsAction()).toMatchObject({ ok: true, data: { purged: 12 } })
    expect(recordAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        actorUserId: 'admin',
        actorLabel: 'Operator',
        action: 'audit.purge',
        details: { purged: 12 }
      })
    )
  })
})
