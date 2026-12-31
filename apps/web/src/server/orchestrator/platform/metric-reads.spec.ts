import { beforeEach, describe, expect, it, vi } from 'vitest'
import { requireAdmin } from '@/server/auth/authorization'
import { orchestratorPlatformClient } from './client'
import { readContainerMetrics, readHostMetrics } from './metric-reads'

vi.mock('server-only', () => ({}))
vi.mock('@/server/auth/authorization', () => ({ requireAdmin: vi.fn() }))
vi.mock('./client', () => ({
  orchestratorPlatformClient: { getHostMetrics: vi.fn(), getContainerMetrics: vi.fn() }
}))
vi.mock('./docker-hosts', () => ({ askDockerHost: (_host: string, ask: () => unknown) => ask() }))

describe('metric reads', () => {
  beforeEach(() => vi.resetAllMocks())

  it('answers administrators only', async () => {
    vi.mocked(requireAdmin).mockRejectedValue(new Error('forbidden'))
    await expect(readHostMetrics({ hostId: 'local' })).rejects.toThrow('forbidden')
    await expect(readContainerMetrics({ hostId: 'local', id: 'c1' })).rejects.toThrow('forbidden')
    expect(orchestratorPlatformClient.getHostMetrics).not.toHaveBeenCalled()
  })
})
