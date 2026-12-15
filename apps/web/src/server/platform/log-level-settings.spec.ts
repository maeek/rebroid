import { beforeEach, expect, it, vi } from 'vitest'
import { recordAuditEvent } from '@/server/audit/events'
import { requireAdmin } from '@/server/auth/authorization'
import { currentLogLevel, setLogLevel } from '@/server/observability/logger'
import { request } from '@/server/orchestrator/request'
import { readLogLevelSettings, saveLogLevels } from './log-level-settings'

vi.mock('@/server/auth/authorization', () => ({ requireAdmin: vi.fn() }))
vi.mock('@/server/audit/events', () => ({ recordAuditEvent: vi.fn() }))
vi.mock('@/server/orchestrator/request', () => ({ request: vi.fn() }))

const saved = {
  startupLevel: 'info',
  services: [
    { service: 'orchestrator', level: 'info' },
    { service: 'web', level: 'debug' },
    { service: 'display-sidecar', level: 'info' },
    { service: 'external-adb', level: 'info' }
  ]
}

beforeEach(() => {
  setLogLevel('info')
  vi.mocked(requireAdmin).mockResolvedValue({ id: 'admin', username: 'admin' } as Awaited<
    ReturnType<typeof requireAdmin>
  >)
  vi.mocked(request).mockResolvedValue(saved)
})

it('authorizes reads and updates before calling the orchestrator', async () => {
  vi.mocked(requireAdmin).mockRejectedValue(new Error('Forbidden'))
  await expect(readLogLevelSettings()).rejects.toThrow('Forbidden')
  await expect(saveLogLevels({ services: [{ service: 'web', level: 'debug' }] })).rejects.toThrow('Forbidden')
  expect(request).not.toHaveBeenCalled()
})

it('rejects unknown services and levels, repeats and extra fields without calling the orchestrator', async () => {
  for (const input of [
    { services: [{ service: 'web', level: 'trace' }] },
    { services: [{ service: 'edge', level: 'debug' }] },
    { services: [] },
    {
      services: [
        { service: 'web', level: 'debug' },
        { service: 'web', level: 'info' }
      ]
    },
    { services: [{ service: 'web', level: 'debug' }], target: 'web' }
  ]) {
    await expect(saveLogLevels(input)).rejects.toThrow('Choose a log level for each service.')
  }
  expect(request).not.toHaveBeenCalled()
  expect(recordAuditEvent).not.toHaveBeenCalled()
})

it("saves the levels, applies the web console's to this process and audits the change", async () => {
  const input = { services: [{ service: 'web', level: 'debug' }] }
  expect(await saveLogLevels(input)).toEqual(saved)
  expect(request).toHaveBeenCalledWith(
    '/platform/logging',
    { method: 'PUT', body: JSON.stringify(input) },
    expect.anything()
  )
  expect(currentLogLevel()).toBe('debug')
  expect(recordAuditEvent).toHaveBeenCalledWith(
    expect.objectContaining({ action: 'settings.log_level.update', details: { levels: { web: 'debug' } } })
  )
})

it('keeps the current level when the orchestrator refuses the change', async () => {
  vi.mocked(request).mockRejectedValue(new Error('Offline'))
  await expect(saveLogLevels({ services: [{ service: 'web', level: 'debug' }] })).rejects.toThrow('Offline')
  expect(currentLogLevel()).toBe('info')
  expect(recordAuditEvent).not.toHaveBeenCalled()
})
