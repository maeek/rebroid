import { beforeEach, describe, expect, it, vi } from 'vitest'
import { canOwnVirtualMachines } from '@/server/users/virtual-machine-owners'
import { fullPermissions } from '@/shared/permissions/permissions'
import { accountContext, machineSummary, virtualMachineHostStatus } from '@/test/orchestrator-fixtures'
import { getCurrentUserContext } from '../../current-user'
import { requireFeature } from '../../features'
import {
  createVirtualMachineAction,
  createVirtualMachineFromTemplateAction,
  importVirtualMachineAction
} from './provisioning-actions'

vi.mock('@/server/observability/request-id', () => ({ getRequestId: () => Promise.resolve('request-id') }))
vi.mock('@/server/observability/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn() } }))
vi.mock('../../current-user', () => ({ getCurrentUserContext: vi.fn() }))
vi.mock('../../features', () => ({ requireFeature: vi.fn() }))
vi.mock('@/server/users/virtual-machine-owners', () => ({
  canOwnVirtualMachines: vi.fn()
}))

const templateId = '6f2c5d1a-3b8e-4c47-9a10-5e2d7f8b9c01'
const host = virtualMachineHostStatus()
const machine = machineSummary({ uuid: '6f2c5d1a-3b8e-4c47-9a10-5e2d7f8b9c02' })
/** Libvirt's own UUIDs need not be of an RFC variant. */
const poolUuid = '11111111-1111-1111-1111-111111111111'
const recipe = {
  osPreset: 'ubuntu' as const,
  vcpus: 2,
  memoryMib: 4096,
  firmware: 'uefi' as const,
  tpm: false,
  cpuMode: 'host-model' as const,
  diskBus: 'virtio' as const,
  nicModel: 'virtio' as const,
  video: 'virtio' as const,
  sound: false,
  guestAgent: true,
  clock: 'utc' as const,
  hyperv: false,
  disk: { kind: 'new' as const, poolUuid, sizeBytes: 1024 ** 3, format: 'qcow2' as const },
  cdrom: null,
  network: { kind: 'network' as const, name: 'default', mac: '52:54:00:ab:cd:ef', fixedIp: '192.168.122.40' },
  autostart: false
}
const fetchMock = vi.fn()
const signIn = (isPlatformAdmin: boolean, permissions = fullPermissions) =>
  vi.mocked(getCurrentUserContext).mockResolvedValue(accountContext({ isPlatformAdmin, permissions }))
const sentBody = () => {
  const [, init] = fetchMock.mock.calls[0] as [string, RequestInit]
  return JSON.parse(init.body as string) as unknown
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.stubGlobal('fetch', fetchMock)
  vi.mocked(requireFeature).mockResolvedValue(undefined)
  signIn(false)
})

describe('create a machine from a template', () => {
  it('returns the machine with the steps that failed after creating it', async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ host, machine, incomplete: ['autostart'] }, { status: 201 }))
    expect(await createVirtualMachineFromTemplateAction({ templateId, machine: { start: true } })).toMatchObject({
      ok: true,
      data: { machine: { uuid: machine.uuid }, incomplete: ['autostart'] }
    })
    const [url] = fetchMock.mock.calls[0] as [string]
    expect(new URL(url).pathname).toBe(`/api/v1/virtual-machines/templates/${templateId}/machines`)
  })
})

describe('create a machine from a template without the permission to start machines', () => {
  beforeEach(() => signIn(false, { ...fullPermissions, 'virtual-machines:start': false }))

  it('refuses to start it', async () => {
    expect(await createVirtualMachineFromTemplateAction({ templateId, machine: { start: true } })).toMatchObject({
      ok: false,
      error: { code: 'forbidden' }
    })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('creates it off', async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ host, machine, incomplete: [] }, { status: 201 }))
    expect(await createVirtualMachineFromTemplateAction({ templateId, machine: { start: false } })).toMatchObject({
      ok: true
    })
    expect(sentBody()).toMatchObject({ start: false })
  })
})

describe.each([
  [
    'from scratch',
    (owner: { ownerUserId?: string | null }) =>
      createVirtualMachineAction({ hostId: 'lab-1', machine: { name: 'web-01', recipe, start: false, ...owner } })
  ],
  [
    'from a file',
    (owner: { ownerUserId?: string | null }) =>
      importVirtualMachineAction({
        hostId: 'lab-1',
        machine: { xml: '<domain/>', name: 'web-01', start: false, ...owner }
      })
  ]
])('the owner of a machine %s', (_, make) => {
  beforeEach(() => {
    signIn(true)
    // The shared setup resets mocks between tests.
    vi.mocked(canOwnVirtualMachines).mockImplementation(async id => id === 'grace')
    fetchMock.mockResolvedValue(Response.json({ host, machine, incomplete: [] }, { status: 201 }))
  })

  it.each([
    ['is the account that makes it', {}, 'user-1'],
    ['is the account that was chosen', { ownerUserId: 'grace' }, 'grace'],
    ['can be nobody', { ownerUserId: null }, null]
  ])('%s', async (_name, given, ownerUserId) => {
    expect(await make(given)).toMatchObject({ ok: true })
    expect(sentBody()).toMatchObject({ ownerUserId })
  })
})
