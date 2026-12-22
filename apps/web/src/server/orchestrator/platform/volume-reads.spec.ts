import { beforeEach, describe, expect, it, vi } from 'vitest'
import { requireAdmin } from '@/server/auth/authorization'
import { orchestratorAppCatalogClient } from '../applications/catalog-client'
import { orchestratorPlatformClient } from './client'
import { readPlatformVolumesGrid } from './volume-reads'
import type { PlatformVolume } from '@/shared/contracts/platform'

vi.mock('server-only', () => ({}))
vi.mock('@/server/auth/authorization', () => ({ requireAdmin: vi.fn() }))
vi.mock('@/server/orchestrator/settings/feature-manifest-cache', () => ({ readFeatureManifest: vi.fn() }))
vi.mock('../applications/catalog-client', () => ({
  orchestratorAppCatalogClient: { listApplicationSummaries: vi.fn() }
}))
vi.mock('./client', () => ({ orchestratorPlatformClient: { listPlatformVolumes: vi.fn() } }))

const volume: PlatformVolume = {
  name: 'rebroid-data-1',
  driver: 'local',
  scope: 'local',
  createdAt: null,
  labels: {},
  managed: true,
  applicationId: 'app-1',
  profile: null,
  orphaned: false,
  containers: [],
  size: { volumeName: 'rebroid-data-1', bytes: null, measuredAt: null, state: 'unknown', failure: null }
}

beforeEach(() => {
  vi.mocked(requireAdmin)
    .mockReset()
    .mockResolvedValue(undefined as never)
  vi.mocked(orchestratorAppCatalogClient.listApplicationSummaries).mockReset()
  vi.mocked(orchestratorPlatformClient.listPlatformVolumes).mockReset()
})

describe('readPlatformVolumesGrid', () => {
  it('checks authorization before reading anything', async () => {
    vi.mocked(requireAdmin).mockRejectedValue(new Error('Forbidden'))

    await expect(readPlatformVolumesGrid()).rejects.toThrow('Forbidden')
    expect(orchestratorPlatformClient.listPlatformVolumes).not.toHaveBeenCalled()
    expect(orchestratorAppCatalogClient.listApplicationSummaries).not.toHaveBeenCalled()
  })

  it('reads the volumes and the device names at the same time', async () => {
    let listVolumes!: (volumes: PlatformVolume[]) => void
    vi.mocked(orchestratorPlatformClient.listPlatformVolumes).mockReturnValue(
      new Promise(resolve => (listVolumes = resolve))
    )
    vi.mocked(orchestratorAppCatalogClient.listApplicationSummaries).mockResolvedValue([
      { id: 'app-1', name: 'Pixel' }
    ] as never)

    const read = readPlatformVolumesGrid()
    await vi.waitFor(() => expect(orchestratorAppCatalogClient.listApplicationSummaries).toHaveBeenCalled())
    listVolumes([volume])

    await expect(read).resolves.toMatchObject({ items: [{ name: 'rebroid-data-1', applicationName: 'Pixel' }] })
  })

  it('still lists volumes when device names cannot be read', async () => {
    vi.mocked(orchestratorPlatformClient.listPlatformVolumes).mockResolvedValue([volume])
    vi.mocked(orchestratorAppCatalogClient.listApplicationSummaries).mockRejectedValue(new Error('down'))

    await expect(readPlatformVolumesGrid()).resolves.toMatchObject({
      items: [{ name: 'rebroid-data-1', applicationName: null }]
    })
  })
})
