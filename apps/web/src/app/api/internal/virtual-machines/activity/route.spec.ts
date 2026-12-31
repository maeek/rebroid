import { beforeEach, describe, expect, it, vi } from 'vitest'
import { POST } from './route'

const mocks = vi.hoisted(() => ({
  hasInternalSecret: vi.fn(),
  recordAuditEventNow: vi.fn(),
  hasAuditReport: vi.fn(),
  readUserDisplayNames: vi.fn(),
  getWebSettings: vi.fn()
}))

vi.mock('@/server/auth/internal-secret', () => ({ hasInternalSecret: mocks.hasInternalSecret }))
vi.mock('@/server/audit/events', () => ({ recordAuditEventNow: mocks.recordAuditEventNow }))
vi.mock('@/server/persistence/audit-repository', () => ({ hasAuditReport: mocks.hasAuditReport }))
vi.mock('@/server/persistence/users-repository', () => ({ readUserDisplayNames: mocks.readUserDisplayNames }))
vi.mock('@/server/web-settings/store', () => ({ getWebSettings: mocks.getWebSettings }))

const now = new Date('2026-12-17T10:00:00.000Z')

const report = (overrides: Record<string, unknown> = {}) => ({
  reportId: '4f2b7e0e-6a4f-4a43-9b6e-2f2d0b1c9a11',
  occurredAt: '2026-12-17T09:59:00.000Z',
  action: 'start',
  actor: { kind: 'user', userId: 'ada-id' },
  outcome: 'success',
  machine: { hostId: 'host-1', hostName: 'Lab host', uuid: 'a0000000-0000-4000-8000-000000000002', name: 'db' },
  ...overrides
})

const send = (body: unknown) =>
  POST(
    new Request('http://127.0.0.1:3101/api/internal/virtual-machines/activity', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body)
    })
  )

beforeEach(() => {
  vi.resetAllMocks()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(now)
  mocks.hasInternalSecret.mockReturnValue(true)
  mocks.hasAuditReport.mockReturnValue(false)
  mocks.recordAuditEventNow.mockResolvedValue(undefined)
  mocks.readUserDisplayNames.mockReturnValue(new Map([['ada-id', 'Ada']]))
  mocks.getWebSettings.mockResolvedValue({ auditRetentionDays: 30 })
})

describe('virtual machine activity from the orchestrator', () => {
  it('audits a change outside Rebroid without an actor account', async () => {
    await send(report({ actor: { kind: 'outside' }, action: 'stop' }))

    expect(mocks.recordAuditEventNow).toHaveBeenCalledWith(
      expect.objectContaining({
        actorUserId: null,
        actorLabel: 'Outside Rebroid',
        actorKind: 'outside',
        action: 'virtual_machine.stop'
      })
    )
  })

  it('fails when the write fails, so the orchestrator keeps the report', async () => {
    mocks.recordAuditEventNow.mockRejectedValue(new Error('Database busy'))

    await expect(send(report())).rejects.toThrow('Database busy')
  })

  it('rejects callers without the secret and malformed or unknown reports', async () => {
    expect((await send(report({ action: 'migrate' }))).status).toBe(400)
    expect((await send(report({ actor: { kind: 'admin' } }))).status).toBe(400)
    expect((await send(report({ reportId: 'not-an-id' }))).status).toBe(400)
    expect((await send(report({ extra: true }))).status).toBe(400)
    expect((await send(null)).status).toBe(400)
    mocks.hasInternalSecret.mockReturnValue(false)
    expect((await send(report())).status).toBe(401)
    expect(mocks.recordAuditEventNow).not.toHaveBeenCalled()
  })
})
