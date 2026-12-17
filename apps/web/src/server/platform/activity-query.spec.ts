import { beforeEach, describe, expect, it, vi } from 'vitest'
import { requireAdmin } from '@/server/auth/authorization'
import { listAuditEvents } from '@/server/persistence/audit-repository'
import { getPlatformActivity } from './activity-query'
import type { AuditEvent, AuditEventPage } from '@/shared/contracts/audit'

vi.mock('server-only', () => ({}))
vi.mock('@/server/audit/audit-messages', async () => {
  const { englishAuditMessages } = await import('@/shared/model/audit-event-presentation')
  return { getAuditMessages: async () => englishAuditMessages }
})
vi.mock('@/server/auth/authorization', () => ({ requireAdmin: vi.fn() }))
vi.mock('@/server/persistence/audit-repository', () => ({ listAuditEvents: vi.fn() }))

const event = (id: number, action: string, category: string): AuditEvent => ({
  id,
  actorUserId: 'admin',
  actorUsername: 'admin',
  actorLabel: 'Admin',
  actorKind: 'user',
  action,
  category,
  resourceType: 'application',
  resourceId: 'app',
  resourceLabel: ' Selgros ',
  outcome: 'success',
  details: {},
  sourceIp: '192.0.2.1',
  userAgent: 'test',
  createdAt: '2026-12-09T10:00:00.000Z'
})

const page = (events: AuditEvent[]): AuditEventPage => ({
  events,
  total: events.length,
  page: 1,
  pageSize: 50,
  summary: { success: events.length, failure: 0, lastEventAt: null }
})

beforeEach(() => {
  vi.mocked(requireAdmin).mockResolvedValue({ id: 'admin' } as Awaited<ReturnType<typeof requireAdmin>>)
})

describe('getPlatformActivity', () => {
  it('rejects members before reading the audit log', async () => {
    vi.mocked(requireAdmin).mockRejectedValue(new Error('Forbidden'))
    await expect(getPlatformActivity()).rejects.toThrow('Forbidden')
    expect(listAuditEvents).not.toHaveBeenCalled()
  })

  it('skips sign-ins, keeps the newest eight and leaves out request details', async () => {
    vi.mocked(listAuditEvents).mockReturnValue(
      page([
        event(1, 'auth.login.success', 'auth'),
        ...Array.from({ length: 10 }, (_, index) => event(index + 2, 'application.start', 'application'))
      ])
    )
    const items = await getPlatformActivity()
    expect(items).toHaveLength(8)
    expect(items[0]).toEqual({
      id: 2,
      action: 'application.start',
      category: 'application',
      title: 'Start application',
      actor: 'admin',
      target: 'Selgros',
      outcome: 'success',
      createdAt: '2026-12-09T10:00:00.000Z'
    })
    expect(listAuditEvents).toHaveBeenCalledWith(
      {},
      expect.objectContaining({ sorting: [{ id: 'createdAt', desc: true }] })
    )
  })
})
