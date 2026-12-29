import { beforeEach, expect, it, vi } from 'vitest'
import { recordAuditEvent } from '@/server/audit/events'
import { requireAdmin } from '@/server/auth/authorization'
import { request } from '@/server/orchestrator/request'
import { readMetricSettings, saveMetricSettings } from './metric-settings'

vi.mock('@/server/auth/authorization', () => ({ requireAdmin: vi.fn() }))
vi.mock('@/server/audit/events', () => ({ recordAuditEvent: vi.fn() }))
vi.mock('@/server/orchestrator/request', () => ({ request: vi.fn() }))

const input = { keepHistory: true, sampleSeconds: 60, retentionDays: 30 }

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireAdmin).mockResolvedValue({ id: 'admin', username: 'admin' } as Awaited<
    ReturnType<typeof requireAdmin>
  >)
  vi.mocked(request).mockResolvedValue({ ...input, hostsBehind: [] })
})

it('is for administrators only', async () => {
  vi.mocked(requireAdmin).mockRejectedValue(new Error('Forbidden'))
  await expect(readMetricSettings()).rejects.toThrow('Forbidden')
  await expect(saveMetricSettings(input)).rejects.toThrow('Forbidden')
  expect(request).not.toHaveBeenCalled()
})

it('refuses other values without asking the orchestrator', async () => {
  for (const wrong of [{ sampleSeconds: 1 }, { retentionDays: 0 }, { retentionDays: 91 }, { extra: true }])
    await expect(saveMetricSettings({ ...input, ...wrong })).rejects.toThrow('Check how often to measure')
  expect(request).not.toHaveBeenCalled()
})

it('saves the settings and records who changed them', async () => {
  await expect(saveMetricSettings(input)).resolves.toEqual({ ...input, hostsBehind: [] })
  expect(request).toHaveBeenCalledWith(
    '/platform/metric-settings',
    { method: 'PUT', body: JSON.stringify(input) },
    expect.anything()
  )
  expect(recordAuditEvent).toHaveBeenCalledWith(
    expect.objectContaining({ action: 'settings.metrics.update', details: input })
  )
})
