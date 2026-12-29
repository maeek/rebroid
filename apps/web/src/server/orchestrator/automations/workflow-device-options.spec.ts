import { beforeEach, expect, it, vi } from 'vitest'
import { listApplicationNames } from '../applications/application-gallery-query'
import { externalDeviceClient } from '../external-devices/client'
import { orchestratorPlatformClient } from '../platform/client'
import { orchestratorVirtualMachinesClient } from '../virtual-machines/client'
import { listWorkflowMachines, readHostedMachines } from './workflow-device-options'

vi.mock('../applications/application-gallery-query', () => ({ listApplicationNames: vi.fn() }))
vi.mock('../external-devices/client', () => ({ externalDeviceClient: { availability: vi.fn(), list: vi.fn() } }))
vi.mock('../external-devices/configured', () => ({ externalDevicesConfigured: () => true }))
vi.mock('../features', () => ({
  readWhileOn: (key: string, read: () => unknown, off: unknown) => (offFeatures.has(key) ? off : read())
}))
vi.mock('../platform/client', () => ({ orchestratorPlatformClient: { listWorkflowContainers: vi.fn() } }))
vi.mock('../container-workspaces/client', () => ({ containerWorkspacesClient: { list: vi.fn() } }))
vi.mock('../virtual-machines/client', () => ({ orchestratorVirtualMachinesClient: { listMachines: vi.fn() } }))

const offFeatures = new Set<string>()
beforeEach(() => {
  vi.clearAllMocks()
  offFeatures.clear()
  vi.mocked(listApplicationNames).mockResolvedValue([])
  vi.mocked(externalDeviceClient.availability, { partial: true }).mockResolvedValue({ enabled: false })
  vi.mocked(orchestratorVirtualMachinesClient.listMachines, { partial: true }).mockResolvedValue({
    hosts: [],
    machines: []
  })
  vi.mocked(orchestratorPlatformClient.listWorkflowContainers).mockResolvedValue([])
})

it('names the managed devices first, then the external devices the account owns', async () => {
  vi.mocked(listApplicationNames).mockResolvedValue([{ id: 'managed', name: 'Lab device' }])
  vi.mocked(externalDeviceClient.availability, { partial: true }).mockResolvedValue({ enabled: true })
  vi.mocked(externalDeviceClient.list, { partial: true, deep: true }).mockResolvedValue([
    { id: 'phone', name: 'Phone', ownerUserId: 'owner' },
    { id: 'foreign', name: 'Other phone', ownerUserId: 'other' }
  ])
  const user = { ownerUserId: 'owner', isPlatformAdmin: true, permissions: { 'devices:use-external': true } }
  expect(await listWorkflowMachines(user as unknown as Parameters<typeof listWorkflowMachines>[0])).toEqual([
    { id: 'managed', name: 'Lab device', kind: 'managed' },
    { id: 'phone', name: 'Phone', kind: 'external' }
  ])
})

const machine = { hostId: 'lab', uuid: 'uuid', name: 'vm-1', displayName: 'Build server', ownerUserId: 'owner' }
const account = (isPlatformAdmin: boolean, view = true) =>
  ({ ownerUserId: 'owner', isPlatformAdmin, permissions: { 'virtual-machines:view': view } }) as unknown as Parameters<
    typeof listWorkflowMachines
  >[0]

it('names every virtual machine the account can see by host and UUID, also without an owner', async () => {
  vi.mocked(orchestratorVirtualMachinesClient.listMachines, { partial: true, deep: true }).mockResolvedValue({
    hosts: [{ hostId: 'lab', name: 'Lab host' }],
    machines: [
      { ...machine, icon: null, osIcon: 'debian' },
      { ...machine, uuid: 'unowned', displayName: 'Spare', icon: null, osIcon: null, ownerUserId: null }
    ]
  })
  expect(await listWorkflowMachines(account(true))).toEqual([
    { kind: 'virtual-machine', hostId: 'lab', hostName: 'Lab host', id: 'uuid', name: 'Build server', icon: 'debian' },
    { kind: 'virtual-machine', hostId: 'lab', hostName: 'Lab host', id: 'unowned', name: 'Spare', icon: null }
  ])
  expect(orchestratorVirtualMachinesClient.listMachines).toHaveBeenLastCalledWith({ userId: 'owner', scope: 'all' })
  await listWorkflowMachines(account(false))
  expect(orchestratorVirtualMachinesClient.listMachines).toHaveBeenLastCalledWith({ userId: 'owner', scope: 'owner' })
})

it('adds the host to the names that machines on two hosts share, in what it names and what it offers', async () => {
  vi.mocked(orchestratorVirtualMachinesClient.listMachines, { partial: true, deep: true }).mockResolvedValue({
    hosts: [
      { hostId: 'lab', name: 'Lab host' },
      { hostId: 'attic', name: 'Attic' }
    ],
    machines: [
      { ...machine, icon: null, osIcon: null },
      { ...machine, hostId: 'attic', icon: null, osIcon: null },
      { ...machine, hostId: 'attic', uuid: 'other', displayName: 'Spare', icon: null, osIcon: null }
    ]
  })
  const names = ['Build server (Lab host)', 'Build server (Attic)', 'Spare']
  const { named, choices } = await readHostedMachines(account(false))
  expect(named.map(({ name }) => name)).toEqual(names)
  expect(choices.map(({ name }) => name)).toEqual(names)
})

it('does not ask for virtual machines while they are off or the account may not see them', async () => {
  await listWorkflowMachines(account(false, false))
  offFeatures.add('feature.virtual-machines')
  await listWorkflowMachines(account(true))
  expect(orchestratorVirtualMachinesClient.listMachines).not.toHaveBeenCalled()
})

it('still names the devices when the virtual machines cannot be read', async () => {
  vi.mocked(listApplicationNames).mockResolvedValue([{ id: 'managed', name: 'Lab device' }])
  vi.mocked(orchestratorVirtualMachinesClient.listMachines).mockRejectedValue(new Error('The host list is away'))
  expect(await listWorkflowMachines(account(true))).toEqual([{ id: 'managed', name: 'Lab device', kind: 'managed' }])
})

it('names containers for administrators only, and does not hold a page up for a silent engine', async () => {
  vi.mocked(orchestratorPlatformClient.listWorkflowContainers).mockResolvedValue([
    { id: 'c1', name: 'db', image: 'postgres:18', composeProject: null }
  ])
  expect(await listWorkflowMachines(account(true))).toEqual([
    { kind: 'container', id: 'db', containerId: 'c1', name: 'db', description: 'postgres:18' }
  ])
  expect(orchestratorPlatformClient.listWorkflowContainers).toHaveBeenLastCalledWith(3_000)
  expect(await listWorkflowMachines(account(false))).toEqual([])
  expect(orchestratorPlatformClient.listWorkflowContainers).toHaveBeenCalledOnce()
})
