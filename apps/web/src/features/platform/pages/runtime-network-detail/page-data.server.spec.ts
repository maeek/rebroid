import { beforeEach, describe, expect, it, vi } from 'vitest'
import { loadRuntimeNetworkDetailPageData } from './page-data.server'

const { getNetwork, getEgress, readHostName } = vi.hoisted(() => ({
  getNetwork: vi.fn(),
  getEgress: vi.fn(),
  readHostName: vi.fn()
}))
vi.mock('@/server/orchestrator/platform/network-actions', () => ({ getPlatformNetworkAction: getNetwork }))
vi.mock('@/server/orchestrator/platform/device-egress-policy', () => ({ loadDeviceEgressPolicy: getEgress }))
vi.mock('../docker-host-name.server', () => ({ readDockerHostName: readHostName }))

const network = { hostId: 'local', id: 'net-1' }

describe('network page loading', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    readHostName.mockResolvedValue(null)
    getNetwork.mockResolvedValue({ network: { labels: { 'com.rebroid.application-id': 'app-1' } } })
  })

  it("loads the outbound policy of the network's device", async () => {
    getEgress.mockResolvedValueOnce({ id: 'app-1' })

    await expect(loadRuntimeNetworkDetailPageData(network)).resolves.toMatchObject({
      egress: { value: { id: 'app-1' } }
    })
    expect(getNetwork).toHaveBeenCalledWith(network)
    expect(getEgress).toHaveBeenCalledWith('app-1')
  })

  it('still shows the network when the policy cannot be read', async () => {
    getEgress.mockRejectedValueOnce(new Error('Device unavailable'))

    await expect(loadRuntimeNetworkDetailPageData(network)).resolves.toMatchObject({
      details: { network: { labels: { 'com.rebroid.application-id': 'app-1' } } },
      egress: { value: null }
    })
  })

  it('reads a network from its own host and no policy of a device here', async () => {
    const remote = { hostId: 'host-2', id: 'net-1' }
    readHostName.mockResolvedValue('Server 2')

    await expect(loadRuntimeNetworkDetailPageData(remote)).resolves.toMatchObject({
      egress: { value: null },
      hostName: { value: 'Server 2' }
    })
    expect(getNetwork).toHaveBeenCalledWith(remote)
    expect(getEgress).not.toHaveBeenCalled()
  })
})
