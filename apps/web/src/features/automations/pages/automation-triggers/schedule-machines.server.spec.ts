import { beforeEach, expect, it, vi } from 'vitest'
import { listVisibleApplications } from '@/server/orchestrator/applications/application-list-query'
import { listExternalWorkflowDevices } from '@/server/orchestrator/automations/workflow-device-options'
import { containerWorkspacesClient } from '@/server/orchestrator/container-workspaces/client'
import { orchestratorPlatformClient } from '@/server/orchestrator/platform/client'
import { orchestratorVirtualMachinesClient } from '@/server/orchestrator/virtual-machines/client'
import { applicationPreview } from '@/shared/testing/application-preview'
import { loadScheduleMachines } from './schedule-machines.server'

vi.mock('@/server/orchestrator/applications/application-list-query', () => ({ listVisibleApplications: vi.fn() }))
vi.mock('@/server/orchestrator/automations/workflow-device-options', async importOriginal => ({
  ...(await importOriginal<typeof import('@/server/orchestrator/automations/workflow-device-options')>()),
  listExternalWorkflowDevices: vi.fn()
}))
vi.mock('@/server/orchestrator/features', () => ({ readWhileOn: (_: string, read: () => unknown) => read() }))
vi.mock('@/server/orchestrator/container-workspaces/client', () => ({
  containerWorkspacesClient: { list: vi.fn() }
}))
vi.mock('@/server/orchestrator/virtual-machines/client', () => ({
  orchestratorVirtualMachinesClient: { listMachines: vi.fn() }
}))
vi.mock('@/server/orchestrator/platform/client', () => ({
  orchestratorPlatformClient: { listWorkflowContainers: vi.fn() }
}))

const administrator = { ownerUserId: 'me', isPlatformAdmin: true, permissions: {} } as unknown as Parameters<
  typeof loadScheduleMachines
>[0]
const machine = { hostId: 'lab', name: 'vm', displayName: null, icon: null, osIcon: null }

beforeEach(() => {
  vi.mocked(listVisibleApplications).mockResolvedValue([{ ...applicationPreview, ownerUserId: 'someone' }])
  vi.mocked(listExternalWorkflowDevices).mockResolvedValue([])
  vi.mocked(containerWorkspacesClient.list).mockResolvedValue({ workspaces: [] })
  vi.mocked(orchestratorPlatformClient.listWorkflowContainers).mockResolvedValue([
    { id: 'c1', name: 'db', image: 'postgres:18', composeProject: null }
  ])
})

it('offers an administrator only their own machines, and names those of others', async () => {
  vi.mocked(orchestratorVirtualMachinesClient.listMachines, { partial: true, deep: true }).mockResolvedValue({
    hosts: [{ hostId: 'lab', name: 'Lab host' }],
    machines: [
      { ...machine, uuid: 'mine', ownerUserId: 'me' },
      { ...machine, uuid: 'theirs', ownerUserId: 'someone' }
    ]
  })
  const { targetApps, hostedMachines, machines } = await loadScheduleMachines(administrator)
  expect(targetApps).toEqual([])
  expect(hostedMachines.map(({ id }) => id)).toEqual(['mine', 'db'])
  expect(machines.map(({ id }) => id)).toEqual([applicationPreview.id, 'mine', 'theirs', 'db'])
})

it('names a machine that a schedule kept after it lost its owner', async () => {
  vi.mocked(orchestratorVirtualMachinesClient.listMachines, { partial: true, deep: true }).mockResolvedValue({
    hosts: [{ hostId: 'lab', name: 'Lab host' }],
    machines: [{ ...machine, uuid: 'unowned', displayName: 'Build server', ownerUserId: null }]
  })
  const { machines } = await loadScheduleMachines(administrator)
  expect(machines).toContainEqual(
    expect.objectContaining({ id: 'unowned', name: 'Build server', hostName: 'Lab host' })
  )
})

it('keeps the other machines and says so when the virtual machines cannot be read', async () => {
  vi.mocked(orchestratorVirtualMachinesClient.listMachines).mockRejectedValue(new Error('The host list is away'))
  expect(await loadScheduleMachines(administrator)).toMatchObject({
    missing: { 'virtual-machine': 'failed' },
    machines: [{ id: applicationPreview.id }, { id: 'db' }]
  })
})

it('leaves containers out for a webhook, without asking the engine', async () => {
  vi.mocked(orchestratorPlatformClient.listWorkflowContainers).mockClear()
  vi.mocked(orchestratorVirtualMachinesClient.listMachines, { partial: true, deep: true }).mockResolvedValue({
    hosts: [],
    machines: [{ ...machine, uuid: 'mine', ownerUserId: 'me' }]
  })
  const { hostedMachines, missing } = await loadScheduleMachines(administrator, { containers: false })
  expect(hostedMachines.map(({ id }) => id)).toEqual(['mine'])
  expect(missing).toEqual({})
  expect(orchestratorPlatformClient.listWorkflowContainers).not.toHaveBeenCalled()
})
