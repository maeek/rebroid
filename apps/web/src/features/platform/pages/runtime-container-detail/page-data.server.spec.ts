import { beforeEach, describe, expect, it, vi } from 'vitest'
import { canOpenContainerTerminal, loadRuntimeContainerDetailPageData } from './page-data.server'

const { getContainer, getNetwork, getEgress, getCurrentUser, readHostName } = vi.hoisted(() => ({
  getContainer: vi.fn(),
  getNetwork: vi.fn(),
  getEgress: vi.fn(),
  getCurrentUser: vi.fn(),
  readHostName: vi.fn()
}))
vi.mock('@/server/auth/authorization', () => ({ getCurrentUser }))
vi.mock('@/server/orchestrator/platform/container-actions', () => ({ getPlatformContainerAction: getContainer }))
vi.mock('@/server/orchestrator/platform/network-actions', () => ({ getPlatformNetworkAction: getNetwork }))
vi.mock('@/server/orchestrator/platform/device-egress-policy', () => ({ loadDeviceEgressPolicy: getEgress }))
vi.mock('../docker-host-name.server', () => ({ readDockerHostName: readHostName }))

const container = { hostId: 'local', id: 'container' }
const remote = { hostId: '0d3f6a52-7c1e-4b88-9a55-2f6f4c1d7e90', id: 'container' }

describe('container page loading', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    getContainer.mockResolvedValue({
      container: { names: ['runtime'], shortId: 'container', labels: {} },
      relatedNetworks: []
    })
    getCurrentUser.mockResolvedValue({ isPlatformAdmin: true })
    getEgress.mockResolvedValue(null)
    readHostName.mockResolvedValue(null)
  })

  it('loads the attached networks for the diagram and drops one that fails', async () => {
    getContainer.mockResolvedValueOnce({
      container: { names: ['runtime'], labels: {} },
      relatedNetworks: [{ id: 'net-1' }, { id: 'net-2' }]
    })
    getNetwork.mockImplementation(async ({ id }: { id: string }) => {
      if (id === 'net-2') throw new Error('Network removed')
      return { network: { id } }
    })

    const result = await loadRuntimeContainerDetailPageData(container)
    expect(getNetwork.mock.calls).toEqual([[{ hostId: 'local', id: 'net-1' }], [{ hostId: 'local', id: 'net-2' }]])
    expect(result).toMatchObject({ canOpenTerminal: true, networks: { value: [{ network: { id: 'net-1' } }] } })
  })

  it("loads the device's outbound policy and leaves it out when it fails", async () => {
    getContainer.mockResolvedValue({
      container: { names: ['runtime'], applicationId: 'app-1', labels: {} },
      relatedNetworks: []
    })
    getEgress.mockResolvedValueOnce({ id: 'app-1' })

    await expect(loadRuntimeContainerDetailPageData(container)).resolves.toMatchObject({
      egress: { value: { id: 'app-1' } }
    })
    expect(getEgress).toHaveBeenCalledWith('app-1')

    getEgress.mockRejectedValueOnce(new Error('Device unavailable'))
    await expect(loadRuntimeContainerDetailPageData(container)).resolves.toMatchObject({ egress: { value: null } })
  })

  it('reads everything from the host of the container and no policy of a device here', async () => {
    getContainer.mockResolvedValueOnce({
      container: { names: ['runtime'], applicationId: 'app-1', labels: {} },
      relatedNetworks: [{ id: 'net-1' }]
    })
    getNetwork.mockResolvedValue({ network: { id: 'net-1' } })
    readHostName.mockResolvedValue('Server 2')

    await expect(loadRuntimeContainerDetailPageData(remote)).resolves.toMatchObject({
      hostId: remote.hostId,
      hostName: { value: 'Server 2' },
      egress: { value: null },
      canOpenTerminal: false
    })
    expect(getContainer).toHaveBeenCalledWith(remote)
    expect(getNetwork).toHaveBeenCalledExactlyOnceWith({ hostId: remote.hostId, id: 'net-1' })
    expect(getEgress).not.toHaveBeenCalled()
  })

  it("opens a terminal only on Rebroid's own host and only for an administrator", async () => {
    await expect(canOpenContainerTerminal('local')).resolves.toBe(true)
    await expect(canOpenContainerTerminal(remote.hostId)).resolves.toBe(false)
    getCurrentUser.mockResolvedValue({ isPlatformAdmin: false })
    await expect(canOpenContainerTerminal('local')).resolves.toBe(false)
  })
})
