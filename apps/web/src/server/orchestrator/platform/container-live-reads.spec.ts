import { beforeEach, expect, it, vi } from 'vitest'
import { GET as readLogs } from '@/app/api/bff/platform/containers/[id]/logs/route'
import { GET as readStats } from '@/app/api/bff/platform/containers/[id]/stats/route'
import { requireAdmin } from '@/server/auth/authorization'
import { orchestratorPlatformClient } from './client'

vi.mock('@/server/auth/authorization', () => ({ requireAdmin: vi.fn() }))
vi.mock('./client', () => ({
  orchestratorPlatformClient: { getPlatformContainerLogs: vi.fn(), getPlatformContainerStats: vi.fn() }
}))

const remoteHostId = '0b6f8a52-3c1e-4d7a-9f10-2e5b7c8d9a01'
const { getPlatformContainerLogs: logs, getPlatformContainerStats: stats } = orchestratorPlatformClient
const context = { params: Promise.resolve({ id: 'db' }) }
const request = (view: string, search: string) =>
  new Request(`https://rebroid.example/api/bff/platform/containers/db/${view}${search}`)

beforeEach(() => {
  vi.resetAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  vi.mocked(logs).mockResolvedValue({ source: 'container', collectedAt: '2026-12-01T10:00:00.000Z', entries: [] })
  vi.mocked(stats).mockResolvedValue({
    cpuUsagePercent: 1,
    memoryUsageBytes: 2,
    memoryLimitBytes: null,
    networkRxBytes: 3,
    networkTxBytes: 4,
    collectedAt: '2026-12-01T10:00:00.000Z'
  })
})

it.each([
  ['', 'local'],
  ['?host=local', 'local'],
  [`?host=${remoteHostId}`, remoteHostId]
])('reads logs and usage with %j from host %s', async (search, hostId) => {
  expect((await readLogs(request('logs', search), context)).status).toBe(200)
  expect(logs).toHaveBeenCalledWith(hostId, 'db', 500, null, expect.any(AbortSignal))
  expect((await readStats(request('stats', search), context)).status).toBe(200)
  expect(stats).toHaveBeenCalledWith(hostId, 'db', expect.any(AbortSignal))
  expect(requireAdmin).toHaveBeenCalledWith('api')
})

it.each(['', 'LOCAL', 'attic', '../local', `${remoteHostId}x`])('refuses host %j before any request', async host => {
  const search = `?${new URLSearchParams({ host }).toString()}`
  expect((await readLogs(request('logs', search), context)).status).toBe(400)
  expect((await readStats(request('stats', search), context)).status).toBe(400)
  expect(logs).not.toHaveBeenCalled()
  expect(stats).not.toHaveBeenCalled()
})
