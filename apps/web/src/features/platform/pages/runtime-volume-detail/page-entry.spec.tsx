import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { orchestratorPlatformClient } from '@/server/orchestrator/platform/client'
import { OrchestratorRequestError } from '@/server/orchestrator/request'
import { WithQueries } from '@/test/with-queries'
import { RuntimeVolumeFrameEntry } from './page-entry'

const remoteHostId = '0d3f6a52-7c1e-4b88-9a55-2f6f4c1d7e90'

vi.mock('next/navigation', () => ({
  usePathname: () => '/',
  useRouter: () => ({ refresh: vi.fn() }),
  unstable_rethrow: vi.fn()
}))
vi.mock('@/server/auth/authorization', () => ({ getCurrentUser: vi.fn(), requireAdmin: vi.fn() }))
vi.mock('@/server/orchestrator/features', () => ({ readWhileOn: vi.fn(), requireFeature: vi.fn() }))
vi.mock('@/server/orchestrator/platform/client', () => ({ orchestratorPlatformClient: { getPlatformVolume: vi.fn() } }))
vi.mock('@/server/orchestrator/platform/container-application-names', () => ({
  readApplicationNames: vi.fn(async () => new Map()),
  withApplicationNames: <T,>(resources: T[]) => resources
}))
vi.mock('../docker-host-name.server', () => ({ readDockerHostName: vi.fn(async () => 'Lab') }))

const getVolume = vi.mocked(orchestratorPlatformClient.getPlatformVolume)
const open = async (hostId: string, name: string) =>
  render(await RuntimeVolumeFrameEntry({ hostId, id: name, children: null }), { wrapper: WithQueries })

beforeEach(() => getVolume.mockReset())

describe('the volume page', () => {
  it('reads the volume on the host of the address and names the host in the trail', async () => {
    getVolume.mockResolvedValueOnce({
      volume: {
        name: 'data',
        driver: 'local',
        scope: 'local',
        createdAt: null,
        labels: {},
        managed: false,
        applicationId: null,
        profile: null,
        orphaned: false,
        containers: [],
        size: { volumeName: 'data', bytes: null, measuredAt: null, state: 'unavailable', failure: null }
      },
      relatedContainers: [],
      inspect: {}
    })
    await open(remoteHostId, 'data')

    expect(getVolume).toHaveBeenCalledExactlyOnceWith(remoteHostId, 'data')
    expect(screen.getByRole('heading', { level: 1, name: 'data' })).toBeVisible()
    expect(screen.getAllByText('data · Lab')[0]).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Overview' })).toHaveAttribute(
      'href',
      `/admin/docker/volumes/${remoteHostId}/data`
    )
  })

  it.each(['build', 'lab', `${remoteHostId}0`])('has no volume of the host %s and asks for none', async hostId => {
    await open(hostId, 'data')

    expect(screen.getByRole('heading', { name: 'Volume not found' })).toBeVisible()
    expect(getVolume).not.toHaveBeenCalled()
  })

  it('says that the volume is unavailable while its host does not answer', async () => {
    getVolume.mockRejectedValueOnce(
      new OrchestratorRequestError('This host does not answer.', 503, 'ref-1', { code: 'host_unavailable' })
    )
    await open(remoteHostId, 'data')

    expect(screen.getByRole('alert')).toHaveTextContent('Volume details unavailable')
    expect(screen.queryByRole('button', { name: 'Remove' })).toBeNull()
  })
})
