import { beforeEach, expect, it, vi } from 'vitest'
import { listApplicationNames } from '../applications/application-gallery-query'
import { externalDeviceClient } from '../external-devices/client'
import { orchestratorPlatformClient } from '../platform/client'
import { orchestratorVirtualMachinesClient } from '../virtual-machines/client'
import { listWorkflowMachines } from './workflow-device-options'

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
  vi.mocked(orchestratorPlatformClient.listWorkflowContainers).mockResolvedValue({ containers: [], failure: null })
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

const account = (isPlatformAdmin: boolean, view = true) =>
  ({ ownerUserId: 'owner', isPlatformAdmin, permissions: { 'virtual-machines:view': view } }) as unknown as Parameters<
    typeof listWorkflowMachines
  >[0]

it('names containers for administrators only, and does not hold a page up for a silent engine', async () => {
  vi.mocked(orchestratorPlatformClient.listWorkflowContainers).mockResolvedValue({
    containers: [
      { id: 'c1', name: 'db', image: 'postgres:18', composeProject: null, hostId: 'local', hostName: null },
      { id: 'c2', name: 'db', image: 'postgres:18', composeProject: null, hostId: 'far', hostName: 'Attic' }
    ],
    failure: null
  })
  expect(await listWorkflowMachines(account(true))).toEqual([
    { kind: 'container', id: 'db', containerId: 'c1', name: 'db', description: 'postgres:18' },
    {
      kind: 'container',
      hostId: 'far',
      hostName: 'Attic',
      id: 'db',
      containerId: 'c2',
      name: 'db (Attic)',
      description: 'Attic · postgres:18'
    }
  ])
  expect(orchestratorPlatformClient.listWorkflowContainers).toHaveBeenLastCalledWith(3_000)
  expect(await listWorkflowMachines(account(false))).toEqual([])
  expect(orchestratorPlatformClient.listWorkflowContainers).toHaveBeenCalledOnce()
})
