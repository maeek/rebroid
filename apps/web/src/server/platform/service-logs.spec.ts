import { beforeEach, expect, it, vi } from 'vitest'
import { requireAdmin } from '@/server/auth/authorization'
import { request } from '@/server/orchestrator/request'
import { readServiceLogs } from './service-logs'

vi.mock('@/server/auth/authorization', () => ({ requireAdmin: vi.fn() }))
vi.mock('@/server/orchestrator/request', () => ({ request: vi.fn() }))

beforeEach(() => {
  vi.mocked(requireAdmin).mockResolvedValue({ id: 'admin' } as Awaited<ReturnType<typeof requireAdmin>>)
  vi.mocked(request).mockResolvedValue({ collectedAt: '', sources: [], entries: [] })
})

it('reads the requested range for an administrator', async () => {
  await readServiceLogs({ tail: 100, sinceSeconds: 900 })
  expect(requireAdmin).toHaveBeenCalledWith('api')
  expect(request).toHaveBeenCalledWith(
    '/platform/logging/entries?tail=100&sinceSeconds=900',
    { signal: undefined },
    expect.anything()
  )
  await readServiceLogs({ tail: 500, sinceSeconds: null })
  expect(request).toHaveBeenLastCalledWith('/platform/logging/entries?tail=500', expect.anything(), expect.anything())
})

it('refuses other users and ranges outside the limits before calling the orchestrator', async () => {
  await expect(readServiceLogs({ tail: 10_001, sinceSeconds: null })).rejects.toThrow('Choose a line count')
  await expect(readServiceLogs({ tail: Number.NaN, sinceSeconds: null })).rejects.toThrow('Choose a line count')
  vi.mocked(requireAdmin).mockRejectedValue(new Error('Forbidden'))
  await expect(readServiceLogs({ tail: 100, sinceSeconds: null })).rejects.toThrow('Forbidden')
  expect(request).not.toHaveBeenCalled()
})
