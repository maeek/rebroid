import { describe, expect, it, vi } from 'vitest'
import { orchestratorPlatformClient } from '../platform/client'
import { emptyRequest, jsonRequest } from '../request'
import { orchestratorAutomationsClient as client } from './client'
vi.mock('../request', () => ({
  emptyRequest: vi.fn(),
  jsonRequest: vi.fn(),
  request: vi.fn(),
  responseRequest: vi.fn()
}))
describe('automation owner boundary', () => {
  it('keeps workflow and platform identifiers inside the authorized operation', async () => {
    expect(() => client.cancelRun('actor', '.')).toThrow('Invalid resource identifier.')
    expect(() => orchestratorPlatformClient.stopPlatformContainer('local', '..')).toThrow(
      'Invalid resource identifier.'
    )
    expect(jsonRequest).not.toHaveBeenCalled()
    expect(emptyRequest).not.toHaveBeenCalled()
    await orchestratorPlatformClient.stopPlatformContainer('local', 'test/container')
    expect(emptyRequest).toHaveBeenCalledWith(
      '/platform/docker/hosts/local/containers/test%2Fcontainer/stop',
      expect.anything(),
      {
        method: 'POST',
        timeoutMs: 90_000
      }
    )
  })
  it('preserves the session owner in both grid queries', async () => {
    const input = { ownerUserId: 'victim', q: 'login' }
    await client.listGrid('actor', input)
    await client.listTriggersGrid('actor', input)
    for (const [path] of vi.mocked(emptyRequest).mock.calls) {
      expect(path).toContain('ownerUserId=actor')
      expect(path).not.toContain('victim')
      expect(path).toContain('q=login')
    }
  })
  it('uses owner-scoped option endpoints for the trigger and run pickers', async () => {
    await client.listOptions('actor')
    await client.listRunnableOptions('actor')
    expect(emptyRequest).toHaveBeenCalledWith('/automations/options?ownerUserId=actor', expect.anything())
    expect(emptyRequest).toHaveBeenCalledWith('/automations/runnable/options?ownerUserId=actor', expect.anything())
  })
  it('preserves the trusted owner in creation and run bodies', async () => {
    await client.create('actor', { ownerUserId: 'victim', yaml: 'test' } as never)
    await client.run('actor', 'workflow', { ownerUserId: 'victim', targetDeviceId: 'app' } as never)
    await client.createTrigger('actor', { ownerUserId: 'victim' } as never)
    await client.runAdHocAi('actor', { ownerUserId: 'victim' } as never)
    for (const [, , body] of vi.mocked(jsonRequest).mock.calls) expect(body).toMatchObject({ ownerUserId: 'actor' })
  })
})
