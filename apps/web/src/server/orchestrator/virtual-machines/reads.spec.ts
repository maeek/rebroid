import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fullPermissions } from '@/shared/permissions/permissions'
import { getCurrentUserContext } from '../current-user'
import { requireFeature } from '../features'
import { readPulses } from './reads'

vi.mock('@/server/observability/request-id', () => ({ getRequestId: () => Promise.resolve('request-id') }))
vi.mock('@/server/observability/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn() } }))
vi.mock('../current-user', () => ({ getCurrentUserContext: vi.fn() }))
vi.mock('../features', () => ({ requireFeature: vi.fn() }))

const machine = { hostId: 'lab-1', uuid: '11111111-1111-1111-1111-111111111111' }
const fetchMock = vi.fn()

beforeEach(() => {
  vi.resetAllMocks()
  vi.stubGlobal('fetch', fetchMock)
  vi.mocked(requireFeature).mockResolvedValue(undefined)
  vi.mocked(getCurrentUserContext).mockResolvedValue({
    ownerUserId: 'user-1',
    isPlatformAdmin: true,
    permissions: fullPermissions,
    quotas: { maxOpenApps: null, maxSessionSeconds: null, maxMemoryMb: null, maxCpuCpus: null }
  })
})
afterEach(() => vi.unstubAllGlobals())

describe('readPulses', () => {
  it('sends the machines and hosts on screen', async () => {
    const input = { machines: [{ ...machine, history: true }], hosts: [{ hostId: 'lab-1' }] }
    fetchMock.mockResolvedValueOnce(Response.json({ machines: [], hosts: [] }))
    expect(await readPulses(input)).toEqual({ machines: [], hosts: [] })
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(JSON.parse(init.body as string)).toEqual(input)
  })

  it('answers a read of nothing itself', async () => {
    expect(await readPulses({ machines: [] })).toEqual({ machines: [], hosts: [] })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it.each([
    ['too many machines', { machines: Array.from({ length: 61 }, () => machine) }],
    ['an unknown field of a machine', { machines: [{ ...machine, more: 1 }] }]
  ])('refuses %s', async (_, input) => {
    await expect(readPulses(input)).rejects.toMatchObject({ status: 400 })
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
