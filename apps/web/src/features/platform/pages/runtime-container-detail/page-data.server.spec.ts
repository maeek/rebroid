import { beforeEach, describe, expect, it, vi } from 'vitest'
import { actionError, actionOk, type ActionResult } from '@/shared/actions/action-result'
import { loadRuntimeContainerDetailPageData } from './page-data.server'

const { getContainer, getSummary, getLogs, getNetwork, getEgress, requireAdmin } = vi.hoisted(() => ({
  getContainer: vi.fn(),
  getSummary: vi.fn(),
  getLogs: vi.fn(),
  getNetwork: vi.fn(),
  getEgress: vi.fn(),
  requireAdmin: vi.fn()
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

describe('container section loading', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    getContainer.mockResolvedValue({ container: { names: ['runtime'], shortId: 'container' }, relatedNetworks: [] })
    getSummary.mockResolvedValue({ container: { id: 'container', names: ['runtime'] }, startedAt: '2026-11-25' })
    getLogs.mockResolvedValue(actionOk({ output: 'ready' }))
    getEgress.mockResolvedValue(null)
  })

  it('does not request logs for the overview', async () => {
    await loadRuntimeContainerDetailPageData('container')
    expect(getContainer).toHaveBeenCalledWith('container')
    expect(getSummary).not.toHaveBeenCalled()
    expect(getLogs).not.toHaveBeenCalled()
  })

  it('loads the attached networks for the overview diagram and drops one that fails', async () => {
    getContainer.mockResolvedValueOnce({
      container: { names: ['runtime'] },
      relatedNetworks: [{ id: 'net-1' }, { id: 'net-2' }]
    })
    getNetwork.mockImplementation(async (id: string) => {
      if (id === 'net-2') throw new Error('Network removed')
      return { network: { id } }
    })

    const result = await loadRuntimeContainerDetailPageData('container')
    expect(getNetwork).toHaveBeenCalledTimes(2)
    expect(result).toMatchObject({ view: 'overview', networks: [{ network: { id: 'net-1' } }] })
  })

  it("loads the device's outbound policy for the overview and leaves it out when it fails", async () => {
    getContainer.mockResolvedValue({ container: { names: ['runtime'], applicationId: 'app-1' }, relatedNetworks: [] })
    getEgress.mockResolvedValueOnce({ id: 'app-1' })

    await expect(loadRuntimeContainerDetailPageData('container')).resolves.toMatchObject({ egress: { id: 'app-1' } })
    expect(getEgress).toHaveBeenCalledWith('app-1')

    getEgress.mockRejectedValueOnce(new Error('Device unavailable'))
    await expect(loadRuntimeContainerDetailPageData('container')).resolves.toMatchObject({ egress: null })
  })

  it('does not load networks for Inspect', async () => {
    await expect(loadRuntimeContainerDetailPageData('container', 'inspect')).resolves.not.toHaveProperty('networks')
    expect(getNetwork).not.toHaveBeenCalled()
    expect(getEgress).not.toHaveBeenCalled()
  })

  it('loads logs immediately for the logs destination', async () => {
    const result = await loadRuntimeContainerDetailPageData('container', 'logs')
    expect(requireAdmin).toHaveBeenCalledOnce()
    expect(getSummary).toHaveBeenCalledWith('local', 'container')
    expect(getContainer).not.toHaveBeenCalled()
    expect(getLogs).toHaveBeenCalledWith('container')
    if (result.view !== 'logs') throw new Error('Expected logs data')
    await expect(result.pendingLogs).resolves.toEqual(actionOk({ output: 'ready' }))
  })

  it('returns container details while logs are pending and confines log failure to that section', async () => {
    const logs = Promise.withResolvers<ActionResult<{ output: string }>>()
    getLogs.mockReturnValueOnce(logs.promise)

    const result = await loadRuntimeContainerDetailPageData('container', 'logs')
    if (result.view !== 'logs') throw new Error('Expected logs data')
    expect(result.summary.container.names).toEqual(['runtime'])
    const failure = actionError({ message: 'Log limit exceeded', status: 413 })
    logs.resolve(failure)
    await expect(result.pendingLogs).resolves.toEqual(failure)
  })

  it('loads only the summary for Terminal', async () => {
    await expect(loadRuntimeContainerDetailPageData('container', 'terminal')).resolves.toMatchObject({
      view: 'terminal',
      summary: { startedAt: '2026-11-25' }
    })
    expect(getContainer).not.toHaveBeenCalled()
    expect(getLogs).not.toHaveBeenCalled()
  })
})
