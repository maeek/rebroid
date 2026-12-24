import { beforeEach, describe, expect, it, vi } from 'vitest'
import plAudit from '@/i18n/messages/pl/audit.json'
import { auditActionLabel, auditMessageLookup } from '@/shared/model/audit-event-presentation'
import { POST } from './route'

const mocks = vi.hoisted(() => ({ hasInternalSecret: vi.fn(), recordAuditEventNow: vi.fn() }))

vi.mock('@/server/auth/internal-secret', () => ({ hasInternalSecret: mocks.hasInternalSecret }))
vi.mock('@/server/audit/events', () => ({
  recordAuditEvent: vi.fn(),
  recordAuditEventNow: mocks.recordAuditEventNow
}))
vi.mock('@/server/persistence/users-repository', () => ({
  readUserDisplayNames: () => new Map([['admin', 'Ada']])
}))

const terminal = {
  terminalId: '4f2b7e0e-6a4f-4a43-9b6e-2f2d0b1c9a11',
  userId: 'admin',
  containerId: 'c'.repeat(64),
  containerName: 'pixel',
  containerUser: 'shell:shell',
  at: '2026-12-24T02:00:00.000Z'
}
const report = (body: unknown) =>
  POST(
    new Request('http://127.0.0.1:3101/api/internal/docker-terminal/activity', {
      method: 'POST',
      body: JSON.stringify(body)
    })
  )

beforeEach(() => {
  vi.resetAllMocks()
  mocks.hasInternalSecret.mockReturnValue(true)
  mocks.recordAuditEventNow.mockResolvedValue(undefined)
})

describe('container terminals reported by the orchestrator', () => {
  it('records who opened one, and answers once that is stored', async () => {
    let store = () => {}
    mocks.recordAuditEventNow.mockReturnValue(new Promise<void>(resolve => (store = resolve)))
    const answered = vi.fn()
    const answer = report({ ...terminal, action: 'opened' }).then(response => {
      answered()
      return response
    })
    await vi.waitFor(() => expect(mocks.recordAuditEventNow).toHaveBeenCalled())
    expect(answered).not.toHaveBeenCalled()
    store()

    expect((await answer).status).toBe(204)
    expect(mocks.recordAuditEventNow).toHaveBeenCalledExactlyOnceWith({
      actorUserId: 'admin',
      actorLabel: 'Ada',
      occurredAt: terminal.at,
      category: 'docker',
      action: 'docker.container.terminal.open',
      resourceType: 'docker_container',
      resourceId: terminal.containerId,
      resourceLabel: 'pixel',
      outcome: 'success',
      details: { terminalId: terminal.terminalId, containerUser: 'shell:shell' }
    })
  })

  it('does not say that it is stored when the write fails', async () => {
    mocks.recordAuditEventNow.mockRejectedValue(new Error('Database busy'))
    await expect(report({ ...terminal, action: 'opened' })).rejects.toThrow('Database busy')
  })

  it('records a refusal, and why and after how long one closed', async () => {
    const { containerName: _, ...unnamed } = terminal
    await report({ ...unnamed, action: 'refused', reason: 'limit' })
    await report({ ...terminal, action: 'closed', reason: 'idle_timeout', durationMs: 300_000 })
    await report({ ...terminal, action: 'closed', reason: 'cleanup_failed', durationMs: 5 })
    expect(
      mocks.recordAuditEventNow.mock.calls.map(([event]) => [
        event.action,
        event.outcome,
        event.details.reason,
        event.details.durationMs
      ])
    ).toEqual([
      ['docker.container.terminal.open', 'failure', 'limit', undefined],
      ['docker.container.terminal.close', 'success', 'idle_timeout', 300_000],
      ['docker.container.terminal.close', 'failure', 'cleanup_failed', 5]
    ])
  })

  it('is refused without the secret, and with anything it does not name', async () => {
    for (const body of [
      { ...terminal, action: 'opened', input: 'cat /etc/shadow' },
      { ...terminal, action: 'opened', containerId: 'pixel' },
      { ...terminal, action: 'opened', containerUser: 'root; reboot' },
      { ...terminal, action: 'refused', reason: 'cat /etc/shadow' },
      { ...terminal, action: 'closed', reason: 'shell_exited' },
      null
    ])
      expect((await report(body)).status).toBe(400)
    mocks.hasInternalSecret.mockReturnValue(false)
    expect((await report({ ...terminal, action: 'opened' })).status).toBe(401)
    expect(mocks.recordAuditEventNow).not.toHaveBeenCalled()
  })

  it('has a name in both languages', () => {
    const actions = ['docker.container.terminal.open', 'docker.container.terminal.close']
    const polish = auditMessageLookup(plAudit)
    expect(actions.map(action => auditActionLabel(action))).toEqual([
      'Open container terminal',
      'Close container terminal'
    ])
    expect(actions.map(action => polish(`action.${action}`))).toEqual([
      'Otwarcie terminala kontenera',
      'Zamknięcie terminala kontenera'
    ])
  })
})
