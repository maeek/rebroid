import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getStoredAppIcons } from '@/server/app-icons/store'
import { orchestratorAppCatalogClient } from '@/server/orchestrator/applications/catalog-client'
import { containerWorkspacesClient } from '@/server/orchestrator/container-workspaces/client'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { externalDeviceClient } from '@/server/orchestrator/external-devices/client'
import { remoteDesktopsClient } from '@/server/orchestrator/remote-desktops/client'
import { OrchestratorRequestError } from '@/server/orchestrator/request'
import { readFeatureManifest } from '@/server/orchestrator/settings/feature-manifest-cache'
import { orchestratorVirtualMachinesClient } from '@/server/orchestrator/virtual-machines/client'
import { listShortcuts } from '@/server/persistence/workflow-shortcuts-repository'
import { readMachineShortcutOptions, readShortcuts } from './queries'
import type { FeatureFlagKey } from '@/shared/contracts/feature-flags'
import type { MachineShortcut, MachineShortcutTarget } from '@/shared/contracts/workflow-shortcut'
import type { PermissionMap } from '@/shared/permissions/permissions'

vi.mock('@/server/app-icons/store', () => ({ getStoredAppIcons: vi.fn() }))
vi.mock('@/server/orchestrator/applications/catalog-client', () => ({
  orchestratorAppCatalogClient: { listApplicationGallery: vi.fn() }
}))
vi.mock('@/server/orchestrator/container-workspaces/client', () => ({ containerWorkspacesClient: { list: vi.fn() } }))
vi.mock('@/server/orchestrator/current-user', () => ({ getCurrentUserContext: vi.fn() }))
vi.mock('@/server/orchestrator/external-devices/client', () => ({ externalDeviceClient: { list: vi.fn() } }))
vi.mock('@/server/orchestrator/remote-desktops/client', () => ({ remoteDesktopsClient: { list: vi.fn() } }))
vi.mock('@/server/orchestrator/settings/feature-manifest-cache', () => ({ readFeatureManifest: vi.fn() }))
vi.mock('@/server/orchestrator/virtual-machines/client', () => ({
  orchestratorVirtualMachinesClient: { listMachines: vi.fn() }
}))
vi.mock('@/server/persistence/users-repository', () => ({
  readUserDisplayNames: (ids: string[]) => new Map(ids.map(id => [id, `Name of ${id}`]))
}))
vi.mock('@/server/persistence/workflow-shortcuts-repository', () => ({ listShortcuts: vi.fn() }))

const uuid = (last: number) => `a0000000-0000-4000-8000-00000000000${last}`
const everyFeature: FeatureFlagKey[] = [
  'feature.android',
  'feature.external-devices',
  'feature.virtual-machines',
  'feature.container-workspaces',
  'feature.remote-desktops'
]
const everyPermission: PermissionMap = {
  'virtual-machines:view': true,
  'container-workspaces:view': true,
  'remote-desktops:view': true
}

const signIn = ({ permissions = everyPermission, isPlatformAdmin = false } = {}) =>
  vi.mocked(getCurrentUserContext, { partial: true }).mockResolvedValue({
    ownerUserId: 'owner',
    isPlatformAdmin,
    permissions
  })
const turnOn = (features: readonly FeatureFlagKey[]) =>
  vi.mocked(readFeatureManifest, { partial: true, deep: true }).mockResolvedValue({
    features: everyFeature.map(key => ({ key, effective: features.includes(key) }))
  })

const reads = {
  managed: vi.mocked(orchestratorAppCatalogClient.listApplicationGallery, { partial: true, deep: true }),
  external: vi.mocked(externalDeviceClient.list, { partial: true, deep: true }),
  'virtual-machine': vi.mocked(orchestratorVirtualMachinesClient.listMachines, { partial: true, deep: true }),
  'container-workspace': vi.mocked(containerWorkspacesClient.list, { partial: true, deep: true }),
  'remote-desktop': vi.mocked(remoteDesktopsClient.list, { partial: true, deep: true })
}
type Kind = keyof typeof reads
const kinds = Object.keys(reads) as Kind[]

const labHost = { hostId: 'lab', name: 'Lab server', state: 'connected', available: true } as const
const server = { hostId: 'lab', uuid: uuid(1), name: 'build', displayName: 'Build server', ownerUserId: 'owner' }

const targets: Record<Kind, MachineShortcutTarget> = {
  managed: { kind: 'managed', targetDeviceId: 'maps' },
  external: { kind: 'external', targetDeviceId: 'pixel' },
  'virtual-machine': { kind: 'virtual-machine', hostId: 'lab', uuid: uuid(1) },
  'container-workspace': { kind: 'container-workspace', id: uuid(2) },
  'remote-desktop': { kind: 'remote-desktop', id: uuid(3) }
}
const shortcutTo = (target: MachineShortcutTarget, id: string = target.kind): MachineShortcut => ({
  kind: 'device',
  id,
  revision: 1,
  schemaVersion: 1,
  createdAt: '',
  updatedAt: '',
  name: `My ${id}`,
  targetName: 'Name when saved',
  target
})
const saved = kinds.map(kind => shortcutTo(targets[kind]))

beforeEach(() => {
  vi.clearAllMocks()
  signIn()
  turnOn(everyFeature)
  vi.mocked(listShortcuts).mockReturnValue(saved)
  vi.mocked(getStoredAppIcons).mockResolvedValue(new Map([['maps', '/api/device-icons/maps']]))
  reads.managed.mockResolvedValue([
    { id: 'maps', ownerUserId: 'owner', name: 'City maps', apkLabel: 'Maps', apkPackageName: 'com.example.maps' }
  ])
  reads.external.mockResolvedValue([
    {
      id: 'pixel',
      ownerUserId: 'owner',
      name: 'Test phone',
      transport: 'tcp',
      connection: { profile: { model: 'P9' } }
    }
  ])
  reads['virtual-machine'].mockResolvedValue({
    hosts: [labHost],
    machines: [{ ...server, icon: null, osIcon: 'debian', color: 'blue' }]
  })
  reads['container-workspace'].mockResolvedValue({
    workspaces: [
      {
        id: uuid(2),
        ownerUserId: 'owner',
        name: 'Research',
        color: null,
        template: { name: 'Web browser' },
        image: { id: 'firefox', name: 'Firefox' }
      }
    ]
  })
  reads['remote-desktop'].mockResolvedValue({
    remoteDesktops: [
      {
        id: uuid(3),
        ownerUserId: 'owner',
        name: 'Office',
        protocol: 'rdp',
        host: 'office.test',
        port: 3389,
        color: null
      }
    ],
    available: true
  })
})

describe('the machines to choose from', () => {
  it('names the owner of the machines of others to an administrator, and leaves out those of nobody', async () => {
    signIn({ permissions: {}, isPlatformAdmin: true })
    reads['virtual-machine'].mockResolvedValue({
      hosts: [labHost],
      machines: [
        { ...server, ownerUserId: 'ann' },
        { ...server, uuid: uuid(4), displayName: 'Mine' },
        { ...server, uuid: uuid(5), displayName: 'Not adopted', ownerUserId: null }
      ]
    })
    const { machines } = await readMachineShortcutOptions('all')
    const servers = machines.filter(({ target }) => target.kind === 'virtual-machine')
    expect(servers.map(({ name, description }) => [name, description])).toEqual([
      ['Build server', 'Lab server · Name of ann'],
      ['Mine', 'Lab server']
    ])
    expect(reads['virtual-machine']).toHaveBeenCalledWith({ userId: 'owner', scope: 'all' })
  })

  it.each(kinds)('says that %s could not be read and offers the others', async kind => {
    reads[kind].mockRejectedValue(new OrchestratorRequestError('Away', 503))
    const { machines, unread } = await readMachineShortcutOptions('all')
    expect(unread).toEqual([kind])
    expect(new Set(machines.map(({ target }) => target.kind))).toEqual(new Set(kinds.filter(item => item !== kind)))
  })

  it.each([
    ['connecting', ['virtual-machine']],
    ['disabled', []]
  ] as const)('mentions a host that is %s only when its machines are still expected', async (state, expected) => {
    reads['virtual-machine'].mockResolvedValue({ hosts: [{ ...labHost, state, available: false }], machines: [] })
    expect((await readMachineShortcutOptions('all')).unread).toEqual(expected)
  })
})

describe('saved shortcuts', () => {
  it('keeps only the machines of the host that was not read', async () => {
    const onHost = (hostId: string, id: string) => shortcutTo({ kind: 'virtual-machine', hostId, uuid: uuid(9) }, id)
    vi.mocked(listShortcuts).mockReturnValue([
      onHost('attic', 'away'),
      onHost('lab', 'deleted'),
      onHost('removed-host', 'without a host')
    ])
    reads['virtual-machine'].mockResolvedValue({
      hosts: [labHost, { ...labHost, hostId: 'attic', name: 'Attic', state: 'unreachable', available: false }],
      machines: [server]
    })
    expect(await readShortcuts('all')).toEqual([{ ...onHost('attic', 'away'), unavailable: true }])
  })

  it.each(['virtual-machine', 'container-workspace', 'remote-desktop'] as const)(
    'leaves out %s without the permission to see it, also while nothing answers',
    async kind => {
      signIn({ permissions: { ...everyPermission, [`${kind}s:view`]: false } })
      for (const read of Object.values(reads)) read.mockRejectedValue(new Error('unreachable'))
      expect((await readShortcuts('all')).map(({ target }) => target.kind)).toEqual(kinds.filter(item => item !== kind))
      expect((await readMachineShortcutOptions('all')).unread).not.toContain(kind)
      expect(reads[kind]).not.toHaveBeenCalled()
    }
  )

  it('leaves out a kind that the orchestrator refuses', async () => {
    reads['remote-desktop'].mockRejectedValueOnce(new OrchestratorRequestError('Forbidden', 403))
    reads['container-workspace'].mockRejectedValueOnce(
      new OrchestratorRequestError('Off', 409, 'request', { code: 'feature_disabled' })
    )
    expect((await readShortcuts('all')).map(({ target }) => target.kind)).toEqual([
      'managed',
      'external',
      'virtual-machine'
    ])
  })
})
