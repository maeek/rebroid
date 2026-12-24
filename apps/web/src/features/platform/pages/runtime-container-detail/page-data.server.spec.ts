import { beforeEach, describe, expect, it, vi } from 'vitest'
import { actionError, actionOk, type ActionResult } from '@/shared/actions/action-result'
import { loadRuntimeContainerDetailPageData } from './page-data.server'

const { getContainer, getSummary, getLogs, getNetwork, getEgress, requireAdmin, readHostName } = vi.hoisted(() => ({
  getContainer: vi.fn(),
  getSummary: vi.fn(),
  getLogs: vi.fn(),
  getNetwork: vi.fn(),
  getEgress: vi.fn(),
  requireAdmin: vi.fn(),
  readHostName: vi.fn()
}))
vi.mock('@/server/auth/authorization', () => ({ requireAdmin }))
vi.mock('@/server/orchestrator/platform/client', () => ({
  orchestratorPlatformClient: { getPlatformContainerSummary: getSummary }
}))
vi.mock('@/server/orchestrator/platform/container-actions', () => ({
  getPlatformContainerAction: getContainer,
  getPlatformContainerLogsAction: getLogs
}))
vi.mock('@/server/orchestrator/platform/network-actions', () => ({ getPlatformNetworkAction: getNetwork }))
vi.mock('@/server/orchestrator/platform/device-egress-policy', () => ({ loadDeviceEgressPolicy: getEgress }))
vi.mock('../docker-host-name.server', () => ({ readDockerHostName: readHostName }))

const container = { hostId: 'local', id: 'container' }

describe('container section loading', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    getContainer.mockResolvedValue({
      container: { names: ['runtime'], shortId: 'container', labels: {} },
      relatedNetworks: []
    })
    getSummary.mockResolvedValue({ container: { id: 'container', names: ['runtime'] }, startedAt: '2026-11-25' })
    getLogs.mockResolvedValue(actionOk({ output: 'ready' }))
    getEgress.mockResolvedValue(null)
    readHostName.mockResolvedValue(null)
  })

  it('does not request logs for the overview', async () => {
    await loadRuntimeContainerDetailPageData(container)
    expect(getContainer).toHaveBeenCalledWith(container)
    expect(getSummary).not.toHaveBeenCalled()
    expect(getLogs).not.toHaveBeenCalled()
  })

  it('loads the attached networks for the overview diagram and drops one that fails', async () => {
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
    expect(result).toMatchObject({ view: 'overview', networks: [{ network: { id: 'net-1' } }] })
  })

  it("loads the device's outbound policy for the overview and leaves it out when it fails", async () => {
    getContainer.mockResolvedValue({
      container: { names: ['runtime'], applicationId: 'app-1', labels: {} },
      relatedNetworks: []
    })
    getEgress.mockResolvedValueOnce({ id: 'app-1' })

    await expect(loadRuntimeContainerDetailPageData(container)).resolves.toMatchObject({ egress: { id: 'app-1' } })
    expect(getEgress).toHaveBeenCalledWith('app-1')

    getEgress.mockRejectedValueOnce(new Error('Device unavailable'))
    await expect(loadRuntimeContainerDetailPageData(container)).resolves.toMatchObject({ egress: null })
  })

  it('does not load networks for Inspect', async () => {
    await expect(loadRuntimeContainerDetailPageData(container, 'inspect')).resolves.not.toHaveProperty('networks')
    expect(getNetwork).not.toHaveBeenCalled()
    expect(getEgress).not.toHaveBeenCalled()
  })

  it('loads logs immediately for the logs destination', async () => {
    const result = await loadRuntimeContainerDetailPageData(container, 'logs')
    expect(requireAdmin).toHaveBeenCalledOnce()
    expect(getSummary).toHaveBeenCalledWith('local', 'container')
    expect(getContainer).not.toHaveBeenCalled()
    expect(getLogs).toHaveBeenCalledWith(container)
    if (result.view !== 'logs') throw new Error('Expected logs data')
    await expect(result.pendingLogs).resolves.toEqual(actionOk({ output: 'ready' }))
  })

  it('returns container details while logs are pending and confines log failure to that section', async () => {
    const logs = Promise.withResolvers<ActionResult<{ output: string }>>()
    getLogs.mockReturnValueOnce(logs.promise)

    const result = await loadRuntimeContainerDetailPageData(container, 'logs')
    if (result.view !== 'logs') throw new Error('Expected logs data')
    expect(result.summary.container.names).toEqual(['runtime'])
    const failure = actionError({ message: 'Log limit exceeded', status: 413 })
    logs.resolve(failure)
    await expect(result.pendingLogs).resolves.toEqual(failure)
  })

  it('reads everything from the host of the container and no policy of a device here', async () => {
    const remote = { hostId: '0d3f6a52-7c1e-4b88-9a55-2f6f4c1d7e90', id: 'container' }
    getContainer.mockResolvedValueOnce({
      container: { names: ['runtime'], applicationId: 'app-1', labels: {} },
      relatedNetworks: [{ id: 'net-1' }]
    })
    getNetwork.mockResolvedValue({ network: { id: 'net-1' } })
    readHostName.mockResolvedValue('Server 2')

    await expect(loadRuntimeContainerDetailPageData(remote)).resolves.toMatchObject({
      hostId: remote.hostId,
      hostName: 'Server 2',
      egress: null
    })
    expect(getContainer).toHaveBeenCalledWith(remote)
    expect(getNetwork).toHaveBeenCalledExactlyOnceWith({ hostId: remote.hostId, id: 'net-1' })
    expect(getEgress).not.toHaveBeenCalled()

    await loadRuntimeContainerDetailPageData(remote, 'logs')
    expect(getSummary).toHaveBeenCalledWith(remote.hostId, 'container')
    expect(getLogs).toHaveBeenCalledWith(remote)
  })

  it('refuses an address that names no host', async () => {
    await expect(loadRuntimeContainerDetailPageData({ hostId: 'no/host', id: 'container' }, 'logs')).rejects.toThrow()
    expect(getSummary).not.toHaveBeenCalled()
  })

  it('loads only the summary for Terminal', async () => {
    await expect(loadRuntimeContainerDetailPageData(container, 'terminal')).resolves.toMatchObject({
      view: 'terminal',
      summary: { startedAt: '2026-11-25' }
    })
    expect(getContainer).not.toHaveBeenCalled()
    expect(getLogs).not.toHaveBeenCalled()
  })
})
