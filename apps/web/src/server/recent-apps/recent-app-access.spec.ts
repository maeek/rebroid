import { beforeEach, describe, expect, it, vi } from 'vitest'
import { orchestratorAppCatalogClient } from '@/server/orchestrator/applications/catalog-client'
import { readContainerWorkspace } from '@/server/orchestrator/container-workspaces/reads'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { readRemoteDesktop } from '@/server/orchestrator/remote-desktops/reads'
import { OrchestratorRequestError } from '@/server/orchestrator/request'
import { authorizeVirtualMachines } from '@/server/orchestrator/virtual-machines/caller'
import { orchestratorVirtualMachinesClient } from '@/server/orchestrator/virtual-machines/client'
import { rememberRecentApp } from './recent-app-access'
import { rememberStoredRecentApp } from './store'

vi.mock('@/server/orchestrator/applications/catalog-client', () => ({
  orchestratorAppCatalogClient: { getApplication: vi.fn() }
}))
vi.mock('@/server/orchestrator/container-workspaces/reads', () => ({ readContainerWorkspace: vi.fn() }))
vi.mock('@/server/orchestrator/current-user', () => ({ getCurrentUserContext: vi.fn() }))
vi.mock('@/server/orchestrator/external-devices/client', () => ({ externalDeviceClient: { get: vi.fn() } }))
vi.mock('@/server/orchestrator/remote-desktops/reads', () => ({ readRemoteDesktop: vi.fn() }))
vi.mock('@/server/orchestrator/virtual-machines/caller', () => ({ authorizeVirtualMachines: vi.fn() }))
vi.mock('@/server/orchestrator/virtual-machines/client', () => ({
  orchestratorVirtualMachinesClient: { getMachine: vi.fn() }
}))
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
  vi.mocked(readContainerWorkspace).mockResolvedValue({} as Awaited<ReturnType<typeof readContainerWorkspace>>)
  vi.mocked(readRemoteDesktop).mockResolvedValue({} as Awaited<ReturnType<typeof readRemoteDesktop>>)
  vi.mocked(orchestratorVirtualMachinesClient.getMachine).mockResolvedValue(
    {} as Awaited<ReturnType<typeof orchestratorVirtualMachinesClient.getMachine>>
  )
})

describe('remembering a remote desktop as a recent machine', () => {
  it('stores the visit when the account may see it, without asking the device catalog', async () => {
    await rememberRecentApp('remote:desktop-1')
    expect(readRemoteDesktop).toHaveBeenCalledWith('desktop-1')
    expect(rememberStoredRecentApp).toHaveBeenCalledWith('signed-in-user', 'remote:desktop-1')
    expect(orchestratorAppCatalogClient.getApplication).not.toHaveBeenCalled()
  })

  it('refuses one that is gone or belongs to somebody else', async () => {
    vi.mocked(readRemoteDesktop).mockRejectedValueOnce(new OrchestratorRequestError('missing', 404))
    await expect(rememberRecentApp('remote:desktop-1')).rejects.toMatchObject({ status: 404 })
    expect(rememberStoredRecentApp).not.toHaveBeenCalled()
  })
})

describe('remembering a container as a recent machine', () => {
  it('stores the visit when the account may see it, and refuses one that is gone', async () => {
    await rememberRecentApp('container:workspace-1')
    expect(readContainerWorkspace).toHaveBeenCalledWith('workspace-1')
    expect(rememberStoredRecentApp).toHaveBeenCalledExactlyOnceWith('signed-in-user', 'container:workspace-1')
    vi.mocked(readContainerWorkspace).mockRejectedValueOnce(new OrchestratorRequestError('missing', 404))
    await expect(rememberRecentApp('container:workspace-1')).rejects.toMatchObject({ status: 404 })
    expect(rememberStoredRecentApp).toHaveBeenCalledOnce()
    expect(orchestratorAppCatalogClient.getApplication).not.toHaveBeenCalled()
  })
})

describe('remembering a virtual machine as a recent machine', () => {
  it('stores the visit when the machine is in the account scope, without asking the device catalog', async () => {
    await rememberRecentApp(id)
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
    await expect(rememberRecentApp(id)).rejects.toMatchObject({ status: 404 })
    expect(rememberStoredRecentApp).not.toHaveBeenCalled()
  })

  it('refuses an account without the permission or with the feature off', async () => {
    vi.mocked(authorizeVirtualMachines).mockRejectedValue(new Error('forbidden'))
    await expect(rememberRecentApp(id)).rejects.toThrow('forbidden')
    expect(orchestratorVirtualMachinesClient.getMachine).not.toHaveBeenCalled()
    expect(rememberStoredRecentApp).not.toHaveBeenCalled()
  })
})
