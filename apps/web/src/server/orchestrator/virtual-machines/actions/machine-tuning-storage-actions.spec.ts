import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fullPermissions, type PermissionMap } from '@/shared/permissions/permissions'
import { accountContext } from '@/test/orchestrator-fixtures'
import { getCurrentUserContext } from '../../current-user'
import { requireFeature } from '../../features'
import {
  beginVirtualMachineBackupAction,
  createVirtualMachineCheckpointAction,
  resizeVirtualMachineDiskAction,
  setVirtualMachineBlockJobSpeedAction,
  startVirtualMachineBlockJobAction,
  updateVirtualMachineTuningAction
} from './machine-tuning-storage-actions'

vi.mock('@/server/observability/request-id', () => ({ getRequestId: () => Promise.resolve('request-id') }))
vi.mock('@/server/observability/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn() } }))
vi.mock('../../current-user', () => ({ getCurrentUserContext: vi.fn() }))
vi.mock('../../features', () => ({ requireFeature: vi.fn() }))

const hostId = 'lab-1'
const uuid = '6f2c5d1a-3b8e-4c47-9a10-5e2d7f8b9c01'
const disks = [{ target: 'vda', include: true }]
const destination = { path: '/images/copy.raw', format: 'raw' as const }
const backup = { disks, destinationDir: '/var/backups' }
const fetchMock = vi.fn()

const startJob = (job: Parameters<typeof startVirtualMachineBlockJobAction>[0]['job']) =>
  startVirtualMachineBlockJobAction({ hostId, uuid, disk: 'vda', job })
const tune = (change: object) =>
  updateVirtualMachineTuningAction({ hostId, uuid, change: { scope: 'both', ...change } })

beforeEach(() => {
  vi.resetAllMocks()
  vi.stubGlobal('fetch', fetchMock)
  vi.mocked(requireFeature).mockResolvedValue(undefined)
  vi.mocked(getCurrentUserContext).mockResolvedValue(accountContext({ isPlatformAdmin: true }))
})
afterEach(() => vi.unstubAllGlobals())

describe('machine tuning and storage actions', () => {
  it('sends a block job as the form fills it in', async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ job: null }))
    expect(await startJob({ kind: 'copy', destination, shallow: false, bandwidthMiBs: undefined })).toMatchObject({
      ok: true
    })
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(new URL(url).pathname).toBe(
      `/api/v1/virtual-machines/hosts/${hostId}/machines/${uuid}/storage/disks/vda/job`
    )
    expect(JSON.parse(String(init.body))).toEqual({ kind: 'copy', destination, shallow: false })
  })

  it('sends a tuning change as the form builds it', async () => {
    const bandwidth = { average: 1000, peak: 0, burst: 0 }
    const change = {
      scope: 'both',
      vcpuPins: [{ vcpu: 0, cpus: [0, 1] }],
      scheduler: { vcpuPeriod: 100_000, vcpuQuota: -1 },
      memoryLimits: { hardLimitKib: null },
      interfaces: [{ mac: '52:54:00:AA:bb:cc', inbound: bandwidth, outbound: null }],
      lifecycle: { crash: 'restart' }
    }
    await tune(change)
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(new URL(url).pathname).toBe(`/api/v1/virtual-machines/hosts/${hostId}/machines/${uuid}/tuning`)
    expect(JSON.parse(String(init.body))).toEqual(change)
  })

  it.each([
    ['change.vcpuPins.0.cpus', () => tune({ vcpuPins: [{ vcpu: 0, cpus: Array(4097).fill(0) }] })],
    ['change.scheduler.cpuShare', () => tune({ scheduler: { cpuShare: 1 } })],
    ['change.interfaces.0.more', () => tune({ interfaces: [{ mac: '52:54:00:aa:bb:cc', more: 1 }] })],
    ['job.bandwidthMiBs', () => startJob({ kind: 'pull', bandwidthMiBs: 1_000_001 })],
    ['job.destination.path', () => startJob({ kind: 'copy', destination: { ...destination, path: '/' } })],
    ['job.destination.more', () => startJob({ kind: 'copy', destination: { ...destination, more: 1 } as never })],
    ['disk', () => resizeVirtualMachineDiskAction({ hostId, uuid, disk: '../vda', bytes: 1 })],
    ['bytes', () => resizeVirtualMachineDiskAction({ hostId, uuid, disk: 'vda', bytes: 0 })],
    [
      'bandwidthMiBs',
      () => setVirtualMachineBlockJobSpeedAction({ hostId, uuid, disk: 'vda', bandwidthMiBs: 1_000_001 })
    ],
    [
      'request.description',
      () =>
        createVirtualMachineCheckpointAction({ hostId, uuid, request: { name: 'cp-1', description: 'x'.repeat(1001) } })
    ],
    [
      'request.disks.0.more',
      () =>
        createVirtualMachineCheckpointAction({
          hostId,
          uuid,
          request: {
            name: 'cp-1',
            disks: [{ ...disks[0], more: 1 } as never]
          }
        })
    ],
    [
      'request.destinationDir',
      () => beginVirtualMachineBackupAction({ hostId, uuid, request: { ...backup, destinationDir: '/a\nb' } })
    ],
    ['request.more', () => beginVirtualMachineBackupAction({ hostId, uuid, request: { ...backup, more: 1 } as never })]
  ])('refuses a wrong %s before calling the orchestrator', async (field, run) => {
    expect(await run()).toMatchObject({
      ok: false,
      error: { code: 'validation', fieldErrors: { [field]: expect.any(Array) } }
    })
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
