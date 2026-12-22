import { beforeEach, describe, expect, it, vi } from 'vitest'
import { PublicActionError } from '@/server/errors/public-action-error'
import { OrchestratorRequestError } from '@/server/orchestrator/request'
import { readStoragePools, readVolumes, readVolumeUsers } from '@/server/orchestrator/virtual-machines/reads'
import { loadVolumesPageData } from './inventory-page-data.server'

const notFound = vi.hoisted(() =>
  vi.fn(() => {
    throw new Error('NEXT_NOT_FOUND')
  })
)
vi.mock('next/navigation', () => ({ notFound, unstable_rethrow: vi.fn() }))
vi.mock('@/server/auth/authorization', () => ({ requireAdmin: vi.fn(), getCurrentUser: vi.fn() }))
vi.mock('@/server/observability/logger', () => ({ logger: { warn: vi.fn(), error: vi.fn() } }))
vi.mock('@/server/orchestrator/virtual-machines/reads', () => ({
  readHosts: vi.fn(),
  readNetworks: vi.fn(),
  readStoragePools: vi.fn(),
  readVolumes: vi.fn(),
  readVolumeUsers: vi.fn()
}))

const hostId = 'lab-1'
const uuid = '6f2c5d1a-3b8e-4c47-9a10-5e2d7f8b9c01'
const host = { hostId, name: 'Lab', available: true, stale: false }
const pool = { hostId, uuid, name: 'spare', state: 'inactive', path: '/srv/spare' }
const refusal = (status: number, code: string) => new OrchestratorRequestError(code, status, 'req-1', { code })

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(readStoragePools).mockResolvedValue({ host, pools: [pool] } as never)
  vi.mocked(readVolumes).mockResolvedValue({ host, volumes: [{ name: 'a.qcow2' }] } as never)
  vi.mocked(readVolumeUsers).mockResolvedValue({ 'a.qcow2': ['web'] })
})

describe('the storage pool page', () => {
  it('shows a pool that is not running, with its volumes unknown', async () => {
    vi.mocked(readVolumes).mockRejectedValue(refusal(409, 'invalid_state'))
    expect(await loadVolumesPageData(hostId, uuid)).toMatchObject({
      hostName: 'Lab',
      pool,
      volumes: { host, volumes: null }
    })
    expect(notFound).not.toHaveBeenCalled()
  })

  it('lists the volumes of a running pool with the machines that use them', async () => {
    expect(await loadVolumesPageData(hostId, uuid)).toMatchObject({
      volumes: { volumes: [{ name: 'a.qcow2' }] },
      users: { 'a.qcow2': ['web'] }
    })
  })

  it('is not found for an unknown pool or an address that is not valid', async () => {
    vi.mocked(readVolumes).mockRejectedValueOnce(refusal(404, 'not_found'))
    await expect(loadVolumesPageData(hostId, uuid)).rejects.toThrow('NEXT_NOT_FOUND')
    vi.mocked(readVolumes).mockRejectedValueOnce(
      new PublicActionError('Invalid storage pool.', { code: 'validation', status: 400 })
    )
    await expect(loadVolumesPageData(hostId, 'nope')).rejects.toThrow('NEXT_NOT_FOUND')
  })

  it('fails as a whole when the orchestrator does not answer', async () => {
    vi.mocked(readVolumes).mockRejectedValue(refusal(503, 'host_unavailable'))
    expect(await loadVolumesPageData(hostId, uuid)).toEqual({ requestId: expect.any(String) })
  })
})
