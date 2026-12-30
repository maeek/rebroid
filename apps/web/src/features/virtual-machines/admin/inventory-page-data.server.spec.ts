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
  vi.mocked(readVolumes).mockResolvedValue({
    host,
    volumes: [{ name: 'a.qcow2' }, { name: 'tools.iso' }],
    guestTools: ['tools.iso']
  } as never)
  vi.mocked(readVolumeUsers).mockResolvedValue({ 'a.qcow2': ['web'] })
})

describe('the storage pool page', () => {
  it('shows a pool that is not running, with its volumes unknown', async () => {
    vi.mocked(readVolumes).mockRejectedValue(refusal(409, 'invalid_state'))
    expect(await loadVolumesPageData(hostId, uuid)).toMatchObject({
      host,
      pool,
      parts: { volumes: { value: { ok: true, data: null } } }
    })
    expect(notFound).not.toHaveBeenCalled()
  })

  it('lists the volumes of a running pool with the machines that use them', async () => {
    expect(await loadVolumesPageData(hostId, uuid)).toMatchObject({
      parts: {
        volumes: {
          value: {
            ok: true,
            data: [
              { name: 'a.qcow2', isGuestTools: false },
              { name: 'tools.iso', isGuestTools: true }
            ]
          }
        },
        users: { value: { 'a.qcow2': ['web'] } }
      }
    })
  })

  it('does not wait for the volumes', async () => {
    vi.mocked(readVolumes).mockReturnValue(new Promise(() => undefined))
    expect(await loadVolumesPageData(hostId, uuid)).toMatchObject({
      pool,
      parts: { volumes: { pending: expect.any(Promise) }, users: { pending: expect.any(Promise) } }
    })
  })

  it('is not found for an unknown pool or an address that is not valid', async () => {
    await expect(loadVolumesPageData(hostId, 'gone')).rejects.toThrow('NEXT_NOT_FOUND')
    vi.mocked(readStoragePools).mockRejectedValueOnce(
      new PublicActionError('Invalid host.', { code: 'validation', status: 400 })
    )
    await expect(loadVolumesPageData('no host', uuid)).rejects.toThrow('NEXT_NOT_FOUND')
  })

  it('names a host that is away instead of its pool', async () => {
    const away = { ...host, available: false }
    vi.mocked(readStoragePools).mockResolvedValue({ host: away, pools: [] } as never)
    expect(await loadVolumesPageData(hostId, uuid)).toEqual({ host: away, pool: null })
  })

  it('keeps the pool when only its volumes cannot be read', async () => {
    vi.mocked(readVolumes).mockRejectedValue(refusal(503, 'host_unavailable'))
    expect(await loadVolumesPageData(hostId, uuid)).toMatchObject({
      pool,
      parts: { volumes: { value: { ok: false, failure: { kind: 'unavailable' } } } }
    })
  })

  it('fails as a whole when the orchestrator does not answer', async () => {
    vi.mocked(readStoragePools).mockRejectedValue(refusal(503, 'host_unavailable'))
    expect(await loadVolumesPageData(hostId, uuid)).toEqual({ requestId: expect.any(String) })
  })
})
