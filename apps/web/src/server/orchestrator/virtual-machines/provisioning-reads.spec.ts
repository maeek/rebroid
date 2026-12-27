import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { fullPermissions } from '@/shared/permissions/permissions'
import { getCurrentUserContext } from '../current-user'
import { requireFeature } from '../features'
import { readMachineRemovalPlan } from './provisioning-reads'

vi.mock('@/server/observability/request-id', () => ({ getRequestId: () => Promise.resolve('request-id') }))
vi.mock('@/server/observability/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn() } }))
vi.mock('../current-user', () => ({ getCurrentUserContext: vi.fn() }))
vi.mock('../features', () => ({ requireFeature: vi.fn() }))

const uuid = '6f2c5d1a-3b8e-4c47-9a10-5e2d7f8b9c02'
const volume = {
  poolUuid: '11111111-1111-1111-1111-111111111111',
  poolName: 'images',
  name: 'web.qcow2',
  capacityBytes: 1024
}
const disk = { target: 'vda', device: 'disk', sharedWith: [], deletable: true, suggested: true }

beforeEach(() => {
  vi.resetAllMocks()
  vi.stubGlobal(
    'fetch',
    vi.fn(() =>
      Promise.resolve(
        Response.json({
          disks: [{ ...disk, volume: { ...volume, path: '/srv/images/web.qcow2' }, source: '/srv/images/web.qcow2' }]
        })
      )
    )
  )
  vi.mocked(requireFeature).mockResolvedValue(undefined)
})
afterEach(() => vi.unstubAllGlobals())

it.each([
  ['shows', true, '/srv/images/web.qcow2'],
  ['hides', false, null]
])('%s where a disk is on the host with backend details %s', async (_name, allowed, source) => {
  vi.mocked(getCurrentUserContext).mockResolvedValue({
    ownerUserId: 'user-1',
    isPlatformAdmin: false,
    permissions: { ...fullPermissions, 'virtual-machines:view-backend-details': allowed },
    quotas: { maxOpenApps: null, maxSessionSeconds: null, maxMemoryMb: null, maxCpuCpus: null }
  })
  expect(await readMachineRemovalPlan('lab-1', uuid)).toEqual({ disks: [{ ...disk, volume, source }] })
})
