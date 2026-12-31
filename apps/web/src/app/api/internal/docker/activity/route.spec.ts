import { beforeEach, describe, expect, it, vi } from 'vitest'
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
})
