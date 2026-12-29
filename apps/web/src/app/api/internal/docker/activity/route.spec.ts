import { beforeEach, describe, expect, it, vi } from 'vitest'
import plAudit from '@/i18n/messages/pl/audit.json'
import { auditActionLabel, auditMessageLookup } from '@/shared/model/audit-event-presentation'
import { POST } from './route'

const mocks = vi.hoisted(() => ({ hasInternalSecret: vi.fn(), recordAuditEvent: vi.fn() }))

vi.mock('@/server/auth/internal-secret', () => ({ hasInternalSecret: mocks.hasInternalSecret }))
vi.mock('@/server/audit/events', () => ({ recordAuditEvent: mocks.recordAuditEvent }))
vi.mock('@/server/persistence/users-repository', () => ({
  readUserDisplayNames: () => new Map([['admin', 'Ada']])
}))

const activity = {
  action: 'exec',
  outcome: 'failed',
  exitCode: 3,
  containerId: 'c'.repeat(64),
  containerName: 'db',
  userId: 'admin',
  workflowName: 'Nightly dump',
  runId: 'run',
  at: '2026-12-23T02:00:00.000Z'
}
const report = (body: unknown) =>
  POST(
    new Request('http://127.0.0.1:3101/api/internal/docker/activity', { method: 'POST', body: JSON.stringify(body) })
  )

beforeEach(() => {
  vi.resetAllMocks()
  mocks.hasInternalSecret.mockReturnValue(true)
})

describe('what workflows did to containers', () => {
  it('is recorded as done by the owner of the workflow', async () => {
    expect((await report(activity)).status).toBe(204)
    expect(mocks.recordAuditEvent).toHaveBeenCalledExactlyOnceWith({
      actorUserId: 'admin',
      actorLabel: 'Ada',
      occurredAt: activity.at,
      category: 'docker',
      action: 'docker.container.exec',
      resourceType: 'docker_container',
      resourceId: activity.containerId,
      resourceLabel: 'db',
      outcome: 'failure',
      details: { workflowName: 'Nightly dump', workflowRunId: 'run', exitCode: 3 }
    })
  })

  it('says when a change may have been made', async () => {
    const { exitCode: _, ...change } = activity
    await report({ ...change, action: 'stop', outcome: 'uncertain' })
    await report({ ...change, action: 'stop', outcome: 'succeeded', userId: 'gone', workflowName: 'x'.repeat(300) })
    expect(
      mocks.recordAuditEvent.mock.calls.map(([event]) => [event.outcome, event.details, event.actorLabel])
    ).toEqual([
      ['failure', { workflowName: 'Nightly dump', workflowRunId: 'run', failure: 'uncertain' }, 'Ada'],
      ['success', { workflowName: 'x'.repeat(200), workflowRunId: 'run' }, 'gone']
    ])
  })

  it('is recorded as done by the scheduled task for an automatic update', async () => {
    const { containerId, containerName, at } = activity
    const update = { action: 'update', containerId, containerName, at, hostId: 'local', taskName: 'Nightly' }
    await report({ ...update, outcome: 'succeeded', result: 'updated' })
    await report({ ...update, outcome: 'failed', result: 'rolled-back' })
    const event = {
      actorUserId: null,
      actorLabel: 'Nightly',
      actorKind: 'scheduled_task',
      occurredAt: at,
      category: 'docker',
      action: 'docker.container.update',
      resourceType: 'docker_container',
      resourceId: containerId,
      resourceLabel: 'db',
      outcome: 'success',
      details: { hostId: 'local' }
    }
    expect(mocks.recordAuditEvent.mock.calls).toEqual([
      [event],
      [{ ...event, outcome: 'failure', details: { hostId: 'local', failure: 'rolled-back' } }]
    ])
    expect((await report({ ...update, outcome: 'failed', result: 'failed', message: 'x' })).status).toBe(400)
    expect((await report({ ...update, outcome: 'failed', result: 'failed', hostId: 'x' })).status).toBe(400)
  })

  it('is refused without the secret, and with anything it does not name', async () => {
    for (const body of [
      { ...activity, action: 'remove' },
      { ...activity, containerId: 'db' },
      { ...activity, command: ['env'] },
      { ...activity, stdout: 'secret' },
      null
    ])
      expect((await report(body)).status).toBe(400)
    mocks.hasInternalSecret.mockReturnValue(false)
    expect((await report(activity)).status).toBe(401)
    expect(mocks.recordAuditEvent).not.toHaveBeenCalled()
  })

  it('has a name in both languages', () => {
    const polish = auditMessageLookup(plAudit)
    const labels = ['restart', 'kill', 'exec'].map(action => `docker.container.${action}`)
    expect(labels.map(action => auditActionLabel(action))).toEqual([
      'Restart container',
      'Force off container',
      'Run command in container'
    ])
    expect(labels.map(action => polish(`action.${action}`))).toEqual([
      'Ponowne uruchomienie kontenera',
      'Wymuszone wyłączenie kontenera',
      'Uruchomienie polecenia w kontenerze'
    ])
  })
})
