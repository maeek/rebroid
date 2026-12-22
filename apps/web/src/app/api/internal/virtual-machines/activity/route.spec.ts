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
  it('keeps the machine record’s display name and icon in the audit details', async () => {
    const base = report().machine
    const response = await send(report({ machine: { ...base, displayName: 'Database', icon: 'debian' } }))

    expect(response.status).toBe(200)
    expect(mocks.recordAuditEventNow).toHaveBeenCalledWith(
      expect.objectContaining({
        resourceLabel: 'db',
        details: expect.objectContaining({ displayName: 'Database', icon: 'debian' })
      })
    )
  })

  it('refuses an icon outside the icon set', async () => {
    const base = report().machine
    const response = await send(report({ machine: { ...base, icon: 'beos' } }))

    expect(response.status).toBe(400)
  })

  it('audits an action by the calling user, at the time it happened, and answers with the retention', async () => {
    const response = await send(report())

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ auditRetentionDays: 30 })
    expect(mocks.recordAuditEventNow).toHaveBeenCalledWith({
      actorUserId: 'ada-id',
      actorLabel: 'Ada',
      actorKind: 'user',
      occurredAt: '2026-12-17T09:59:00.000Z',
      category: 'virtual_machine',
      action: 'virtual_machine.start',
      resourceType: 'virtual_machine',
      resourceId: 'host-1/a0000000-0000-4000-8000-000000000002',
      resourceLabel: 'db',
      outcome: 'success',
      details: {
        reportId: '4f2b7e0e-6a4f-4a43-9b6e-2f2d0b1c9a11',
        hostId: 'host-1',
        hostName: 'Lab host'
      },
      retentionDays: 30
    })
  })

  it('audits a scheduled task by its name, with no account', async () => {
    await send(report({ actor: { kind: 'scheduled_task', name: 'Morning start' }, action: 'force-off' }))

    expect(mocks.recordAuditEventNow).toHaveBeenCalledWith(
      expect.objectContaining({
        actorUserId: null,
        actorLabel: 'Morning start',
        actorKind: 'scheduled_task',
        action: 'virtual_machine.force_off'
      })
    )
  })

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

  it('audits an opened console with what it allows', async () => {
    await send(report({ action: 'console-opened', console: { control: false, clipboard: false } }))

    expect(mocks.recordAuditEventNow).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'virtual_machine.console_opened',
        details: expect.objectContaining({ control: false, clipboard: false })
      })
    )
  })

  it('keeps the workflow run behind an action, which stays the action of its owner', async () => {
    await send(report({ workflow: { name: 'Nightly', runId: 'run-1' } }))

    expect(mocks.recordAuditEventNow).toHaveBeenCalledWith(
      expect.objectContaining({
        actorUserId: 'ada-id',
        details: expect.objectContaining({ workflowName: 'Nightly', workflowRunId: 'run-1' })
      })
    )
  })

  it('keeps a failure and an autostart value in the details', async () => {
    await send(report({ outcome: 'failure', failure: 'InvalidState', action: 'autostart', enabled: false }))

    expect(mocks.recordAuditEventNow).toHaveBeenCalledWith(
      expect.objectContaining({
        outcome: 'failure',
        details: expect.objectContaining({ failure: 'InvalidState', enabled: false })
      })
    )
  })

  it('records a console setup with when it applies', async () => {
    await send(report({ action: 'console-setup', appliesAt: 'next-start' }))

    expect(mocks.recordAuditEventNow).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'virtual_machine.console_setup',
        details: expect.objectContaining({ appliesAt: 'next-start' })
      })
    )
  })

  it('falls back to the user id when the account is gone', async () => {
    mocks.readUserDisplayNames.mockReturnValue(new Map())

    await send(report())

    expect(mocks.recordAuditEventNow).toHaveBeenCalledWith(expect.objectContaining({ actorLabel: 'ada-id' }))
  })

  it('answers 200 without writing again for a delivery it already has', async () => {
    mocks.hasAuditReport.mockReturnValue(true)

    expect((await send(report())).status).toBe(200)
    expect(mocks.recordAuditEventNow).not.toHaveBeenCalled()
  })

  it('answers 200 without writing a report past the audit retention', async () => {
    const response = await send(report({ occurredAt: '2026-10-01T00:00:00.000Z' }))

    expect(response.status).toBe(200)
    expect(mocks.recordAuditEventNow).not.toHaveBeenCalled()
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
