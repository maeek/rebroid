import { randomUUID } from 'node:crypto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { GET } from '@/app/api/bff/devices/[id]/runtime/stats/route'
import { orchestratorPlatformClient } from '@/server/orchestrator/platform/client'
import { getAccessibleApplication } from './actions/common/action-helpers'
import type { AndroidApplication } from '@/shared/contracts/application'

vi.mock('server-only', () => ({}))
vi.mock('@/server/observability/request-id', () => ({ getRequestId: () => Promise.resolve('request-id') }))
vi.mock('@/server/orchestrator/platform/client', () => ({
  orchestratorPlatformClient: { getPlatformContainerStats: vi.fn() }
}))
vi.mock('./actions/common/action-helpers', async importOriginal => ({
  ...(await importOriginal<typeof import('./actions/common/action-helpers')>()),
  getAccessibleApplication: vi.fn()
}))

describe('device live resources endpoint', () => {
  const id = randomUUID()
  const stats = {
    cpuUsagePercent: 12.5,
    memoryUsageBytes: 1024,
    memoryLimitBytes: null,
    networkRxBytes: 10,
    networkTxBytes: 20,
    collectedAt: '2026-12-14T10:00:00.000Z'
  }
  const getStats = () =>
    GET(new Request(`https://rebroid.example/api/bff/devices/${id}/runtime/stats`), {
      params: Promise.resolve({ id })
    })
  const accessible = (currentStatus: string, containerId: string | null) =>
    vi.mocked(getAccessibleApplication).mockResolvedValue({
      app: { status: { currentStatus }, runtime: { containerId } } as unknown as AndroidApplication,
      user: {} as Awaited<ReturnType<typeof getAccessibleApplication>>['user']
    })

  beforeEach(() => {
    vi.resetAllMocks()
  })

  it('reads the stored runtime container and requires backend detail access', async () => {
    accessible('running', 'stored-container')
    vi.mocked(orchestratorPlatformClient.getPlatformContainerStats).mockResolvedValue(stats)
    const response = await getStats()
    await expect(response.json()).resolves.toMatchObject({ ok: true, data: stats })
    expect(orchestratorPlatformClient.getPlatformContainerStats).toHaveBeenCalledWith(
      'local',
      'stored-container',
      expect.any(AbortSignal)
    )
    const [, access] = vi.mocked(getAccessibleApplication).mock.calls[0]
    expect(access?.response).toBe('api')
    expect(() =>
      access?.authorize?.({ permissions: {} } as Parameters<NonNullable<typeof access.authorize>>[0])
    ).toThrow('You do not have permission to view backend details.')
  })

  it('answers a conflict without reading Docker while the device is stopped', async () => {
    accessible('stopped', 'stored-container')
    const response = await getStats()
    expect(response.status).toBe(409)
    expect(orchestratorPlatformClient.getPlatformContainerStats).not.toHaveBeenCalled()
  })
})
