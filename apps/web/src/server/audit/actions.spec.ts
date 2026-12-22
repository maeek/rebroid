import { beforeEach, describe, expect, it, vi } from 'vitest'
import { requireAdmin } from '@/server/auth/authorization'
import { PublicActionError } from '@/server/errors/public-action-error'
import { purgeAuditEvents } from '@/server/persistence/audit-repository'
import { saveWebSettings } from '@/server/web-settings/store'
import { purgeAllAuditEventsAction, saveAuditRetentionAction } from './actions'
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
  it('denies mutations before reading or writing settings and audit data', async () => {
    vi.mocked(requireAdmin).mockRejectedValue(new PublicActionError('Forbidden', { code: 'forbidden', status: 403 }))
    const denied = { ok: false, error: { message: 'Forbidden', status: 403 } }
    await expect(purgeAllAuditEventsAction()).resolves.toMatchObject(denied)
    await expect(saveAuditRetentionAction(30)).resolves.toMatchObject(denied)
    expect(purgeAuditEvents).not.toHaveBeenCalled()
    expect(saveWebSettings).not.toHaveBeenCalled()
    expect(recordAuditEvent).not.toHaveBeenCalled()
  })

  it.each([0, -1, 3651, NaN, Infinity, 1.5])(
    'rejects invalid retention instead of silently restoring defaults: %s',
    async value => {
      await expect(saveAuditRetentionAction(value)).resolves.toMatchObject({
        ok: false,
        error: { code: 'validation', message: 'Retention must be a whole number between 1 and 3,650 days.' }
      })
      expect(saveWebSettings).not.toHaveBeenCalled()
      expect(recordAuditEvent).not.toHaveBeenCalled()
    }
  )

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
