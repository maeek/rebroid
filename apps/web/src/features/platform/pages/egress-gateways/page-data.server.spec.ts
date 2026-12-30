import { beforeEach, describe, expect, it, vi } from 'vitest'
import { requireAdmin } from '@/server/auth/authorization'
import { orchestratorEgressGatewaysClient } from '@/server/orchestrator/egress-gateways/client'
import { OrchestratorRequestError } from '@/server/orchestrator/request'
import { loadEgressGatewaysPageData } from './page-data.server'

vi.mock('next/navigation', () => ({ unstable_rethrow: vi.fn() }))
vi.mock('@/server/auth/authorization', () => ({ requireAdmin: vi.fn() }))
vi.mock('@/server/orchestrator/egress-gateways/client', () => ({ orchestratorEgressGatewaysClient: { list: vi.fn() } }))

const list = { availability: { available: false, reason: 'Egress gateways are turned off.' }, gateways: [] }

describe('Egress gateways page data', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.mocked(requireAdmin).mockResolvedValue({ isPlatformAdmin: true } as Awaited<ReturnType<typeof requireAdmin>>)
  })

  it('reads the gateways with their availability for an administrator', async () => {
    vi.mocked(orchestratorEgressGatewaysClient.list).mockResolvedValue(list)
    await expect(loadEgressGatewaysPageData()).resolves.toEqual({
      source: { value: { ok: true, data: list } },
      canViewContainers: true
    })
    expect(requireAdmin).toHaveBeenCalledOnce()
  })

  it('reports an orchestrator outage with its request ID instead of an empty list', async () => {
    vi.mocked(orchestratorEgressGatewaysClient.list).mockRejectedValue(
      new OrchestratorRequestError('offline', 503, '7a0c3c4e-1f0b-4c55-9d8b-6a3e5d2f1b10')
    )
    await expect(loadEgressGatewaysPageData()).resolves.toMatchObject({
      source: { value: { ok: false, failure: { requestId: '7a0c3c4e-1f0b-4c55-9d8b-6a3e5d2f1b10' } } },
      canViewContainers: true
    })
  })
})
