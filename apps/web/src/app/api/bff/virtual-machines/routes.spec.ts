import { beforeEach, describe, expect, it, vi } from 'vitest'
import { PublicActionError } from '@/server/errors/public-action-error'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { loadFeatureFlags, requireAnyFeature, requireFeature } from '@/server/orchestrator/features'
import { OrchestratorRequestError } from '@/server/orchestrator/request'
import { orchestratorVirtualMachinesClient as client } from '@/server/orchestrator/virtual-machines/client'
import { machineTuningStorageClient as tuningStorage } from '@/server/orchestrator/virtual-machines/machine-tuning-storage-client'
import { listVirtualMachineAccounts } from '@/server/users/virtual-machine-owners'
import { previewFeature } from '@/shared/testing/preview-features'
import { GET as getAccounts } from './accounts/route'
import { GET as getNetworks } from './hosts/[hostId]/networks/route'
import { GET as getPublicKey } from './hosts/[hostId]/public-key/route'
import { GET as getResources } from './hosts/[hostId]/resources/route'
import { GET as getHost } from './hosts/[hostId]/route'
import { GET as getVolumes } from './hosts/[hostId]/storage-pools/[poolUuid]/volumes/route'
import { GET as getPools } from './hosts/[hostId]/storage-pools/route'
import { GET as getHosts } from './hosts/route'
import { GET as getMachineConsole } from './machines/[hostId]/[uuid]/console/route'
import { GET as getMachineScreenshot } from './machines/[hostId]/[uuid]/console/screenshot/route'
import { GET as getMachineCompatibility } from './machines/[hostId]/[uuid]/definition/compatibility/route'
import { GET as getMachinePendingChanges } from './machines/[hostId]/[uuid]/definition/pending/route'
import { POST as forceOffMachine } from './machines/[hostId]/[uuid]/force-off/route'
import { GET as getMachineGuest } from './machines/[hostId]/[uuid]/guest/route'
import { GET as getMachineHealth } from './machines/[hostId]/[uuid]/health/route'
import { GET as getMachine } from './machines/[hostId]/[uuid]/route'
import { GET as getMachineSnapshots } from './machines/[hostId]/[uuid]/snapshots/route'
import { GET as getMachineStats } from './machines/[hostId]/[uuid]/stats/route'
import { GET as getMachineStorage } from './machines/[hostId]/[uuid]/storage/route'
import { GET as getMachineTuning } from './machines/[hostId]/[uuid]/tuning/route'
import { GET as getMachineXml } from './machines/[hostId]/[uuid]/xml/route'
import { GET as getMachines } from './machines/route'
import type { PermissionMap } from '@/shared/permissions/permissions'

vi.mock('@/server/orchestrator/current-user', () => ({ getCurrentUserContext: vi.fn() }))
vi.mock('@/server/orchestrator/features', () => ({
  loadFeatureFlags: vi.fn(),
  requireAnyFeature: vi.fn(),
  requireFeature: vi.fn()
}))
vi.mock('@/server/orchestrator/virtual-machines/client', () => ({
  orchestratorVirtualMachinesClient: {
    listMachines: vi.fn(),
    getMachine: vi.fn(),
    getConsoleInfo: vi.fn(),
    getScreenshot: vi.fn(),
    getMachineXml: vi.fn(),
    getMachineStats: vi.fn(),
    getPendingChanges: vi.fn(),
    getCompatibility: vi.fn(),
    getHealth: vi.fn(),
    getGuestInfo: vi.fn(),
    listSnapshots: vi.fn(),
    listHosts: vi.fn(),
    getHostPublicKey: vi.fn(),
    getHostResources: vi.fn(),
    listNetworks: vi.fn(),
    listStoragePools: vi.fn(),
    listVolumes: vi.fn(),
    runAction: vi.fn()
  }
}))
vi.mock('@/server/orchestrator/virtual-machines/machine-tuning-storage-client', () => ({
  machineTuningStorageClient: { getTuning: vi.fn(), getStorage: vi.fn() }
}))
vi.mock('@/server/users/virtual-machine-owners', () => ({ listVirtualMachineAccounts: vi.fn() }))
vi.mock('@/server/observability/request-id', () => ({ getRequestId: () => Promise.resolve('request-id') }))
vi.mock('@/server/observability/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn() } }))

const hostId = 'local'
const uuid = '0b8f8a1e-5d4c-4a8e-9a43-3f0c4c3ad111'
const hostStatus = { hostId, name: 'Local', kind: 'local', state: 'connected', available: true, stale: false }
const hardware = { disks: [{ target: 'vda' }], interfaces: [], graphics: [] }
const consoleInfo = { vnc: { state: 'ready' } }

const permissionMap = (...ids: string[]) => Object.fromEntries(ids.map(id => [id, true])) as PermissionMap
const signInAs = (ownerUserId: string, permissions: PermissionMap, isPlatformAdmin = false) =>
  vi
    .mocked(getCurrentUserContext)
    .mockResolvedValue({ ownerUserId, isPlatformAdmin, permissions, quotas: {} } as Awaited<
      ReturnType<typeof getCurrentUserContext>
    >)

const get = (handler: (request: Request, context: { params: Promise<never> }) => Promise<Response>, params = {}) =>
  handler(new Request('https://rebroid.example/api/bff/virtual-machines'), { params: Promise.resolve(params as never) })

const machineParams = { hostId, uuid }
const hostParams = { hostId }

type Route = {
  name: string
  call: () => Promise<Response>
  permission: 'view' | 'view-backend-details' | 'manage-snapshots' | 'admin'
}
const routes: Route[] = [
  { name: 'machines', call: () => get(getMachines as never), permission: 'view' },
  { name: 'machine', call: () => get(getMachine as never, machineParams), permission: 'view' },
  { name: 'machine console', call: () => get(getMachineConsole as never, machineParams), permission: 'view' },
  { name: 'machine XML', call: () => get(getMachineXml as never, machineParams), permission: 'view-backend-details' },
  { name: 'machine stats', call: () => get(getMachineStats as never, machineParams), permission: 'view' },
  {
    name: 'machine pending changes',
    call: () => get(getMachinePendingChanges as never, machineParams),
    permission: 'view-backend-details'
  },
  {
    name: 'machine compatibility',
    call: () => get(getMachineCompatibility as never, machineParams),
    permission: 'view-backend-details'
  },
  {
    name: 'machine health',
    call: () => get(getMachineHealth as never, machineParams),
    permission: 'view-backend-details'
  },
  {
    name: 'machine guest',
    call: () => get(getMachineGuest as never, machineParams),
    permission: 'view-backend-details'
  },
  {
    name: 'machine snapshots',
    call: () => get(getMachineSnapshots as never, machineParams),
    permission: 'manage-snapshots'
  },
  { name: 'machine tuning', call: () => get(getMachineTuning as never, machineParams), permission: 'admin' },
  { name: 'machine storage', call: () => get(getMachineStorage as never, machineParams), permission: 'admin' },
  { name: 'accounts', call: () => get(getAccounts as never), permission: 'admin' },
  { name: 'hosts', call: () => get(getHosts as never), permission: 'admin' },
  { name: 'host', call: () => get(getHost as never, hostParams), permission: 'admin' },
  { name: 'host public key', call: () => get(getPublicKey as never, hostParams), permission: 'admin' },
  { name: 'host resources', call: () => get(getResources as never, hostParams), permission: 'admin' },
  { name: 'networks', call: () => get(getNetworks as never, hostParams), permission: 'admin' },
  { name: 'storage pools', call: () => get(getPools as never, hostParams), permission: 'admin' },
  { name: 'volumes', call: () => get(getVolumes as never, { hostId, poolUuid: uuid }), permission: 'admin' }
]

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(requireFeature).mockResolvedValue(undefined)
  vi.mocked(requireAnyFeature).mockResolvedValue(undefined)
  vi.mocked(loadFeatureFlags).mockResolvedValue({
    revision: 1,
    features: [previewFeature('feature.virtual-machines', 'virtual-machines')]
  })
  signInAs('admin-1', {}, true)
  vi.mocked(client.listMachines).mockResolvedValue({ hosts: [hostStatus], machines: [] } as never)
  vi.mocked(client.getMachine).mockResolvedValue({
    host: hostStatus,
    machine: { hostId, uuid, name: 'vm', ...hardware }
  } as never)
  vi.mocked(client.getConsoleInfo).mockResolvedValue(consoleInfo as never)
  vi.mocked(client.getMachineXml).mockResolvedValue({ host: hostStatus, xml: '<domain/>' } as never)
  vi.mocked(client.getMachineStats).mockResolvedValue({ host: hostStatus, stats: null } as never)
  vi.mocked(client.getPendingChanges).mockResolvedValue({ running: false, changes: [] } as never)
  vi.mocked(client.getCompatibility).mockResolvedValue({ checks: [] } as never)
  vi.mocked(client.getHealth).mockResolvedValue({ running: false, disks: [] } as never)
  vi.mocked(client.getGuestInfo).mockResolvedValue({ running: false, agent: 'unavailable' } as never)
  vi.mocked(client.listSnapshots).mockResolvedValue([])
  vi.mocked(client.listHosts).mockResolvedValue([{ id: hostId, name: 'Local', kind: 'local', state: {} }] as never)
  vi.mocked(client.getHostPublicKey).mockResolvedValue({ publicKey: 'ssh-ed25519 AAAA' } as never)
  vi.mocked(client.getHostResources).mockResolvedValue({ cpuCount: 4 } as never)
  vi.mocked(client.listNetworks).mockResolvedValue({ host: hostStatus, networks: [] } as never)
  vi.mocked(client.listStoragePools).mockResolvedValue({ host: hostStatus, pools: [] } as never)
  vi.mocked(client.listVolumes).mockResolvedValue({ host: hostStatus, poolUuid: uuid, volumes: [] } as never)
  vi.mocked(listVirtualMachineAccounts).mockResolvedValue([])
  vi.mocked(tuningStorage.getTuning).mockResolvedValue({ running: false } as never)
  vi.mocked(tuningStorage.getStorage).mockResolvedValue({ disks: [] } as never)
})

describe.each(routes)('GET $name', ({ call, permission }) => {
  it('answers 401 without a signed-in account and never calls the orchestrator', async () => {
    vi.mocked(getCurrentUserContext).mockRejectedValue(
      new PublicActionError('Sign in to continue.', { code: 'unauthenticated', status: 401 })
    )
    expect((await call()).status).toBe(401)
    expect(requireFeature).not.toHaveBeenCalled()
    for (const read of [...Object.values(client), ...Object.values(tuningStorage)]) expect(read).not.toHaveBeenCalled()
  })

  it('answers 403 without the permission', async () => {
    signInAs('user-1', permissionMap('virtual-machines:open-console'))
    expect((await call()).status).toBe(403)
    expect(listVirtualMachineAccounts).not.toHaveBeenCalled()
    for (const read of [...Object.values(client), ...Object.values(tuningStorage)]) expect(read).not.toHaveBeenCalled()
  })

  it('answers 200 with the permission', async () => {
    if (permission === 'admin') signInAs('admin-1', {}, true)
    else signInAs('user-1', permissionMap('virtual-machines:view', `virtual-machines:${permission}`))
    expect((await call()).status).toBe(200)
  })
})

describe('GET machine screenshot', () => {
  const call = () => get(getMachineScreenshot as never, machineParams)

  it("takes the console's permission, not the one to view the machine", async () => {
    signInAs('user-1', permissionMap('virtual-machines:view'))
    expect((await call()).status).toBe(403)
    expect(client.getScreenshot).not.toHaveBeenCalled()
  })

  it('reads the picture for the account that asks', async () => {
    const picture = { pngBase64: 'iVBORw0KGgo=', width: 640, height: 400 }
    vi.mocked(client.getScreenshot).mockResolvedValue(picture)
    signInAs('user-1', permissionMap('virtual-machines:view', 'virtual-machines:open-console'))
    const response = await call()
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ data: picture })
    expect(client.getScreenshot).toHaveBeenCalledWith(
      { userId: 'user-1', scope: 'owner' },
      hostId,
      uuid,
      expect.any(AbortSignal)
    )
  })
})

describe('feature flag', () => {
  it('answers 404 for every route, hosts included, while the feature is off', async () => {
    const off = new PublicActionError('Feature unavailable.', { code: 'not_found', status: 404 })
    vi.mocked(requireFeature).mockRejectedValue(off)
    vi.mocked(requireAnyFeature).mockRejectedValue(off)
    for (const { name, call } of routes) {
      expect((await call()).status, name).toBe(404)
    }
    expect(requireFeature).toHaveBeenCalledWith('feature.virtual-machines', 'api')
    // The hosts are there for Docker too.
    expect(requireAnyFeature).toHaveBeenCalledWith(['feature.virtual-machines', 'feature.docker'], 'api')
    for (const read of [...Object.values(client), ...Object.values(tuningStorage)]) expect(read).not.toHaveBeenCalled()
  })
})

describe('scope', () => {
  it('reads as the owner for users and as all for administrators', async () => {
    signInAs('user-1', permissionMap('virtual-machines:view'))
    await get(getMachines as never)
    expect(client.listMachines).toHaveBeenLastCalledWith({ userId: 'user-1', scope: 'owner' })

    signInAs('admin-1', {}, true)
    await get(getMachines as never)
    expect(client.listMachines).toHaveBeenLastCalledWith({ userId: 'admin-1', scope: 'all' })
  })

  it('answers 404 for a machine outside the caller scope, as the orchestrator does', async () => {
    signInAs('user-1', permissionMap('virtual-machines:view'))
    vi.mocked(client.getMachine).mockRejectedValue(
      new OrchestratorRequestError('Machine not found.', 404, 'request-id', { code: 'not_found' })
    )
    const response = await get(getMachine as never, machineParams)
    expect(response.status).toBe(404)
    expect(await response.json()).toMatchObject({ ok: false, error: { code: 'not_found' } })
  })

  it('answers 404 for an unknown host', async () => {
    expect((await get(getHost as never, { hostId: 'missing' })).status).toBe(404)
  })
})

describe('machine detail', () => {
  it('leaves out the hardware without view-backend-details', async () => {
    signInAs('user-1', permissionMap('virtual-machines:view'))
    const body = await (await get(getMachine as never, machineParams)).json()
    expect(body.data.machine).toMatchObject({ uuid, name: 'vm' })
    expect(body.data.machine).not.toHaveProperty('disks')
    expect(body.data.machine).not.toHaveProperty('interfaces')
    expect(body.data.machine).not.toHaveProperty('graphics')
    expect(body.data.console).toEqual(consoleInfo)
  })

  it('includes the hardware with view-backend-details', async () => {
    signInAs('user-1', permissionMap('virtual-machines:view', 'virtual-machines:view-backend-details'))
    const body = await (await get(getMachine as never, machineParams)).json()
    expect(body.data.machine.disks).toEqual(hardware.disks)
  })

  it('refuses an identifier that is not a machine UUID', async () => {
    expect((await get(getMachine as never, { hostId, uuid: 'not-a-uuid' })).status).toBe(400)
    expect(client.getMachine).not.toHaveBeenCalled()
  })
})

describe('host public key', () => {
  it('reads the key of the host', async () => {
    await get(getPublicKey as never, hostParams)
    expect(client.getHostPublicKey).toHaveBeenCalledWith(hostId)
  })
})

describe('POST force-off', () => {
  const forceOff = (params = machineParams) => get(forceOffMachine as never, params)

  it('needs the permission to view and to stop machines', async () => {
    signInAs('user-1', permissionMap('virtual-machines:view'))
    expect((await forceOff()).status).toBe(403)
    signInAs('user-1', permissionMap('virtual-machines:stop'))
    expect((await forceOff()).status).toBe(403)
    expect(client.runAction).not.toHaveBeenCalled()
  })

  it('forces the machine off as the caller and answers with its state', async () => {
    signInAs('user-1', permissionMap('virtual-machines:view', 'virtual-machines:stop'))
    vi.mocked(client.runAction).mockResolvedValue({ host: hostStatus, machine: { uuid, state: 'shutoff' } } as never)
    const response = await forceOff()
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ ok: true, data: { machine: { state: 'shutoff' } } })
    expect(client.runAction).toHaveBeenCalledWith(
      { userId: 'user-1', scope: 'owner' },
      hostId,
      uuid,
      'force-off',
      undefined
    )
  })

  it('refuses an identifier that is not a machine UUID', async () => {
    expect((await forceOff({ hostId, uuid: 'not-a-uuid' })).status).toBe(400)
    expect(client.runAction).not.toHaveBeenCalled()
  })
})

describe('error mapping', () => {
  it('maps a host that is down to an unavailable answer and its own copy', async () => {
    vi.mocked(client.listMachines).mockRejectedValue(
      new OrchestratorRequestError('agent on kvm1.internal refused', 503, 'request-id', {
        code: 'host_unavailable',
        retryable: true
      })
    )
    const response = await get(getMachines as never)
    expect(response.status).toBe(503)
    expect(await response.json()).toMatchObject({
      ok: false,
      error: {
        code: 'upstream_unavailable',
        message: 'The host is unavailable.',
        messageKey: 'errors.orchestrator.host_unavailable',
        retryable: true
      }
    })
  })

  it('maps an unsupported request to a validation answer', async () => {
    vi.mocked(client.getMachineXml).mockRejectedValue(
      new OrchestratorRequestError('transient', 422, 'request-id', { code: 'unsupported' })
    )
    const response = await get(getMachineXml as never, machineParams)
    expect(response.status).toBe(422)
    expect(await response.json()).toMatchObject({
      error: { code: 'validation', message: expect.stringContaining('not support') }
    })
  })
})

describe('host public key conflicts', () => {
  it('answers a conflict without any key once the orchestrator withholds it for an authorized host', async () => {
    vi.mocked(client.getHostPublicKey).mockRejectedValue(
      new OrchestratorRequestError('The host is in the wrong state.', 409, 'request-id', { code: 'invalid_state' })
    )
    const response = await get(getPublicKey as never, { hostId: 'lab-1' })
    expect(response.status).toBe(409)
    const body = JSON.stringify(await response.json())
    expect(body).not.toContain('ssh-ed25519')
    expect(body).not.toContain('authorized_keys')
  })
})
