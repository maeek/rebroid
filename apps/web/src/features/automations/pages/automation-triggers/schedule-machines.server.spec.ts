import { beforeEach, expect, it, vi } from 'vitest'
import { listVisibleApplications } from '@/server/orchestrator/applications/application-list-query'
import {
  listExternalWorkflowDevices,
  readVisibleVirtualMachines
} from '@/server/orchestrator/automations/workflow-device-options'
import { applicationPreview } from '@/shared/testing/application-preview'
import { loadScheduleMachines } from './schedule-machines.server'

vi.mock('@/server/orchestrator/applications/application-list-query', () => ({ listVisibleApplications: vi.fn() }))
vi.mock('@/server/orchestrator/automations/workflow-device-options', async importOriginal => ({
  ...(await importOriginal<typeof import('@/server/orchestrator/automations/workflow-device-options')>()),
  listExternalWorkflowDevices: vi.fn(),
  readVisibleVirtualMachines: vi.fn()
}))

const administrator = { ownerUserId: 'me', isPlatformAdmin: true, permissions: {} } as unknown as Parameters<
  typeof loadScheduleMachines
>[0]
const machine = { hostId: 'lab', name: 'vm', displayName: null, icon: null, osIcon: null }

beforeEach(() => {
  vi.mocked(listVisibleApplications).mockResolvedValue([{ ...applicationPreview, ownerUserId: 'someone' }])
  vi.mocked(listExternalWorkflowDevices).mockResolvedValue([])
})

it('offers an administrator only their own machines, and names those of others', async () => {
  vi.mocked(readVisibleVirtualMachines, { partial: true, deep: true }).mockResolvedValue({
    hosts: [{ hostId: 'lab', name: 'Lab host' }],
    machines: [
      { ...machine, uuid: 'mine', ownerUserId: 'me' },
      { ...machine, uuid: 'theirs', ownerUserId: 'someone' }
    ]
  })
  const { targetApps, virtualMachines, machines } = await loadScheduleMachines(administrator)
  expect(targetApps).toEqual([])
  expect(virtualMachines?.map(({ id }) => id)).toEqual(['mine'])
  expect(machines.map(({ id }) => id)).toEqual([applicationPreview.id, 'mine', 'theirs'])
})

it('names a machine that a schedule kept after it lost its owner', async () => {
  vi.mocked(readVisibleVirtualMachines, { partial: true, deep: true }).mockResolvedValue({
    hosts: [{ hostId: 'lab', name: 'Lab host' }],
    machines: [{ ...machine, uuid: 'unowned', displayName: 'Build server', ownerUserId: null }]
  })
  const { machines } = await loadScheduleMachines(administrator)
  expect(machines).toContainEqual(
    expect.objectContaining({ id: 'unowned', name: 'Build server', hostName: 'Lab host' })
  )
})

it('keeps the devices and says so when the virtual machines cannot be read', async () => {
  vi.mocked(readVisibleVirtualMachines).mockResolvedValue(null)
  expect(await loadScheduleMachines(administrator)).toMatchObject({
    virtualMachines: null,
    machines: [{ id: applicationPreview.id }]
  })
})
