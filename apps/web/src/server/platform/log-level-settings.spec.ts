import { beforeEach, expect, it, vi } from 'vitest'
import { recordAuditEvent } from '@/server/audit/events'
import { requireAdmin } from '@/server/auth/authorization'
import { currentLogLevel, setLogLevel } from '@/server/observability/logger'
import { request } from '@/server/orchestrator/request'
import { readLogLevelSettings, saveLogLevel } from './log-level-settings'

vi.mock('@/server/auth/authorization', () => ({ requireAdmin: vi.fn() }))
vi.mock('@/server/audit/events', () => ({ recordAuditEvent: vi.fn() }))
vi.mock('@/server/orchestrator/request', () => ({ request: vi.fn() }))

beforeEach(() => {
  setLogLevel('info')
  vi.mocked(requireAdmin).mockResolvedValue({ id: 'admin', username: 'admin' } as Awaited<
    ReturnType<typeof requireAdmin>
  >)
  vi.mocked(request).mockResolvedValue({ level: 'debug', startupLevel: 'info' })
})

it('authorizes reads and updates before calling the orchestrator', async () => {
  vi.mocked(requireAdmin).mockRejectedValue(new Error('Forbidden'))
  await expect(readLogLevelSettings()).rejects.toThrow('Forbidden')
  await expect(saveLogLevel({ level: 'debug' })).rejects.toThrow('Forbidden')
  expect(request).not.toHaveBeenCalled()
})

it('rejects unknown levels and extra fields without calling the orchestrator', async () => {
  await expect(saveLogLevel({ level: 'trace' })).rejects.toThrow('Choose a log level.')
  await expect(saveLogLevel({ level: 'debug', target: 'web' })).rejects.toThrow('Choose a log level.')
  expect(request).not.toHaveBeenCalled()
  expect(recordAuditEvent).not.toHaveBeenCalled()
})

it('saves the level, applies it to this process and audits the change', async () => {
  expect(await saveLogLevel({ level: 'debug' })).toEqual({ level: 'debug', startupLevel: 'info' })
  expect(request).toHaveBeenCalledWith(
    '/platform/logging',
    { method: 'PUT', body: JSON.stringify({ level: 'debug' }) },
    expect.anything()
  )
  expect(currentLogLevel()).toBe('debug')
  expect(recordAuditEvent).toHaveBeenCalledWith(
    expect.objectContaining({ action: 'settings.log_level.update', details: { level: 'debug' } })
  )
})

it('keeps the current level when the orchestrator refuses the change', async () => {
  vi.mocked(request).mockRejectedValue(new Error('Offline'))
  await expect(saveLogLevel({ level: 'debug' })).rejects.toThrow('Offline')
  expect(currentLogLevel()).toBe('info')
  expect(recordAuditEvent).not.toHaveBeenCalled()
})
