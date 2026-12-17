import { beforeEach, describe, expect, it, vi } from 'vitest'
import { orchestratorAppCatalogClient } from '@/server/orchestrator/applications/catalog-client'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { OrchestratorRequestError } from '@/server/orchestrator/request'
import { authorizeVirtualMachines } from '@/server/orchestrator/virtual-machines/caller'
import { orchestratorVirtualMachinesClient } from '@/server/orchestrator/virtual-machines/client'
import { rememberRecentAppAction } from './actions'
import { rememberStoredRecentApp } from './store'

vi.mock('@/server/orchestrator/applications/catalog-client', () => ({
  orchestratorAppCatalogClient: { getApplication: vi.fn() }
}))
vi.mock('@/server/orchestrator/current-user', () => ({ getCurrentUserContext: vi.fn() }))
vi.mock('@/server/orchestrator/external-devices/client', () => ({ externalDeviceClient: { get: vi.fn() } }))
vi.mock('@/server/orchestrator/virtual-machines/caller', () => ({ authorizeVirtualMachines: vi.fn() }))
vi.mock('@/server/orchestrator/virtual-machines/client', () => ({
  orchestratorVirtualMachinesClient: { getMachine: vi.fn() }
}))
vi.mock('./service', () => ({ listVisibleRecentApps: vi.fn(() => Promise.resolve([])) }))
vi.mock('./store', () => ({ rememberStoredRecentApp: vi.fn(), dismissStoredRecentApp: vi.fn() }))

const uuid = '6f2c5d1a-3b8e-4c47-9a10-5e2d7f8b9c01'
const id = `vm:lab-2:${uuid}`

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(getCurrentUserContext).mockResolvedValue({
    ownerUserId: 'signed-in-user',
    isPlatformAdmin: false,
    permissions: {}
  } as Awaited<ReturnType<typeof getCurrentUserContext>>)
  vi.mocked(authorizeVirtualMachines).mockResolvedValue({
    caller: { userId: 'signed-in-user', scope: 'owner' }
  } as Awaited<ReturnType<typeof authorizeVirtualMachines>>)
  vi.mocked(orchestratorVirtualMachinesClient.getMachine).mockResolvedValue(
    {} as Awaited<ReturnType<typeof orchestratorVirtualMachinesClient.getMachine>>
  )
})

describe('remembering a virtual machine as a recent machine', () => {
  it('stores the visit when the machine is in the account scope, without asking the device catalog', async () => {
    await rememberRecentAppAction(id)
    expect(authorizeVirtualMachines).toHaveBeenCalledWith('view')
    expect(orchestratorVirtualMachinesClient.getMachine).toHaveBeenCalledWith(
      { userId: 'signed-in-user', scope: 'owner' },
      'lab-2',
      uuid
    )
    expect(rememberStoredRecentApp).toHaveBeenCalledWith('signed-in-user', id)
    expect(orchestratorAppCatalogClient.getApplication).not.toHaveBeenCalled()
  })

  it('refuses a machine the account cannot see', async () => {
    vi.mocked(orchestratorVirtualMachinesClient.getMachine).mockRejectedValue(
      new OrchestratorRequestError('missing', 404)
    )
    await expect(rememberRecentAppAction(id)).rejects.toMatchObject({ status: 404 })
    expect(rememberStoredRecentApp).not.toHaveBeenCalled()
  })

  it('refuses an account without the permission or with the feature off', async () => {
    vi.mocked(authorizeVirtualMachines).mockRejectedValue(new Error('forbidden'))
    await expect(rememberRecentAppAction(id)).rejects.toThrow('forbidden')
    expect(orchestratorVirtualMachinesClient.getMachine).not.toHaveBeenCalled()
    expect(rememberStoredRecentApp).not.toHaveBeenCalled()
  })
})
