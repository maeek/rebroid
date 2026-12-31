import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { canOwnVirtualMachines } from '@/server/users/virtual-machine-owners'
import { fullPermissions } from '@/shared/permissions/permissions'
import { accountContext, machineSummary, virtualMachineHostStatus } from '@/test/orchestrator-fixtures'
import { getCurrentUserContext } from '../../current-user'
import { requireFeature } from '../../features'
import { planVirtualMachineImport, previewNewMachineXml } from '../provisioning-reads'
import {
  createVirtualMachineAction,
  createVirtualMachineFromTemplateAction,
  deleteVirtualMachineAction,
  importVirtualMachineAction,
  saveVirtualMachineTemplateAction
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
const template = { name: 'Lab', description: '', hostId: 'lab-1', recipe, maxPerUser: null, enabled: true }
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
afterEach(() => vi.unstubAllGlobals())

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

describe('what the provisioning actions send', () => {
  beforeEach(() => signIn(true))

  it('sends the recipe with its values unjudged and the texts trimmed', async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ host, machine, incomplete: [] }, { status: 201 }))
    // The orchestrator says in words that this is too little memory.
    const small = { ...recipe, memoryMib: 1 }
    const result = await createVirtualMachineAction({
      hostId: 'lab-1',
      machine: {
        name: 'web-01',
        displayName: ' Web ',
        recipe: small,
        xml: null,
        start: true
      }
    })
    expect(result).toMatchObject({ ok: true })
    expect(sentBody()).toEqual({
      name: 'web-01',
      displayName: 'Web',
      recipe: small,
      xml: null,
      ownerUserId: 'user-1',
      start: true
    })
  })

  it.each([
    [
      'a machine',
      () => createVirtualMachineAction({ hostId: 'lab-1', machine: { name: 'x'.repeat(65), recipe, start: true } }),
      'machine.name'
    ],
    [
      'a machine with an unknown recipe field',
      () =>
        createVirtualMachineAction({
          hostId: 'lab-1',
          machine: {
            name: 'web-01',
            recipe: { ...recipe, network: { ...recipe.network, more: 1 } },
            start: true
          } as never
        }),
      'machine.recipe.network.more'
    ],
    [
      'a machine from a template',
      () =>
        createVirtualMachineFromTemplateAction({ templateId, machine: { displayName: 'x'.repeat(65), start: true } }),
      'machine.displayName'
    ],
    [
      'an import',
      () => importVirtualMachineAction({ hostId: 'lab-1', machine: { xml: '', name: 'web-01', start: false } }),
      'machine.xml'
    ],
    ['a template', () => saveVirtualMachineTemplateAction({ id: null, ...template, name: 'x'.repeat(81) }), 'name'],
    [
      'a template with an unknown recipe field',
      () => saveVirtualMachineTemplateAction({ id: null, ...template, recipe: { ...recipe, more: 1 } as never }),
      'recipe.more'
    ],
    [
      'a deletion',
      () =>
        deleteVirtualMachineAction({
          hostId: 'lab-1',
          uuid: machine.uuid,
          removal: {
            volumes: [{ poolUuid, volume: 'x'.repeat(256) }],
            forceOff: false
          }
        }),
      'removal.volumes.0.volume'
    ],
    [
      'a deletion with an unknown volume field',
      () =>
        deleteVirtualMachineAction({
          hostId: 'lab-1',
          uuid: machine.uuid,
          removal: {
            volumes: [{ poolUuid, volume: 'a.qcow2', more: 1 }],
            forceOff: false
          } as never
        }),
      'removal.volumes.0.more'
    ]
  ])('refuses %s', async (_, act, field) => {
    const result = await act()
    expect(result.ok ? [] : Object.keys(result.error.fieldErrors ?? {})).toEqual([field])
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('refuses a preview with an unknown recipe field', async () => {
    await expect(
      previewNewMachineXml('lab-1', { name: 'web-01', recipe: { ...recipe, more: 1 } })
    ).rejects.toMatchObject({ status: 400 })
    expect(fetchMock).not.toHaveBeenCalled()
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

  it('has to be able to own one', async () => {
    expect(await make({ ownerUserId: 'eve' })).toMatchObject({ ok: false, error: { code: 'validation' } })
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('import a machine without being an administrator', () => {
  it('neither plans nor creates it', async () => {
    await expect(planVirtualMachineImport('lab-1', { xml: '<domain/>' })).rejects.toMatchObject({ status: 403 })
    expect(
      await importVirtualMachineAction({ hostId: 'lab-1', machine: { xml: '<domain/>', name: 'web-01', start: false } })
    ).toMatchObject({ ok: false, error: { code: 'forbidden' } })
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
