import { beforeEach, describe, expect, it, vi } from 'vitest'
import { loadRuntimeNetworkDetailPageData } from './page-data.server'

const { getNetwork, getEgress } = vi.hoisted(() => ({ getNetwork: vi.fn(), getEgress: vi.fn() }))
vi.mock('@/server/orchestrator/platform/network-actions', () => ({ getPlatformNetworkAction: getNetwork }))
vi.mock('@/server/orchestrator/platform/device-egress-policy', () => ({ loadDeviceEgressPolicy: getEgress }))

describe('network page loading', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    getNetwork.mockResolvedValue({ network: { labels: { 'com.rebroid.application-id': 'app-1' } } })
  })

  it("loads the outbound policy of the network's device", async () => {
    getEgress.mockResolvedValueOnce({ id: 'app-1' })

    await expect(loadRuntimeNetworkDetailPageData('net-1')).resolves.toMatchObject({ egress: { id: 'app-1' } })
    expect(getNetwork).toHaveBeenCalledWith('net-1')
    expect(getEgress).toHaveBeenCalledWith('app-1')
  })

  it('still shows the network when the policy cannot be read', async () => {
    getEgress.mockRejectedValueOnce(new Error('Device unavailable'))

    await expect(loadRuntimeNetworkDetailPageData('net-1')).resolves.toMatchObject({
      details: { network: { labels: { 'com.rebroid.application-id': 'app-1' } } },
      egress: null
    })
  })
})
