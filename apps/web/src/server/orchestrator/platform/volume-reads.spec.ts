import { beforeEach, describe, expect, it, vi } from 'vitest'
import { orchestratorAppCatalogClient } from '../applications/catalog-client'
import { orchestratorPlatformClient } from './client'
import { readPlatformVolumeDetails } from './volume-reads'
import type { PlatformVolume } from '@/shared/contracts/platform'

vi.mock('@/server/auth/authorization', () => ({ requireAdmin: () => Promise.resolve() }))
vi.mock('@/server/orchestrator/settings/feature-manifest-cache', () => ({ readFeatureManifest: vi.fn() }))
vi.mock('../applications/catalog-client', () => ({
  orchestratorAppCatalogClient: { listApplicationSummaries: vi.fn() }
}))
vi.mock('./client', () => ({
  orchestratorPlatformClient: { getPlatformVolume: vi.fn() }
}))

const attic = '0b6f8a52-3c1e-4d7a-9f10-2e5b7c8d9a01'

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
  vi.mocked(orchestratorAppCatalogClient.listApplicationSummaries).mockReset()
  vi.mocked(orchestratorPlatformClient.getPlatformVolume).mockReset()
})

describe('readPlatformVolumeDetails', () => {
  it('reads a volume of another host without the device names', async () => {
    const details = { volume, inspect: {}, relatedContainers: [] }
    vi.mocked(orchestratorPlatformClient.getPlatformVolume).mockResolvedValue(details)
    await expect(readPlatformVolumeDetails({ hostId: attic, id: volume.name })).resolves.toEqual(details)
    expect(orchestratorPlatformClient.getPlatformVolume).toHaveBeenCalledWith(attic, volume.name)
    expect(orchestratorAppCatalogClient.listApplicationSummaries).not.toHaveBeenCalled()
  })

  it('refuses a host that cannot exist before any request', async () => {
    await expect(readPlatformVolumeDetails({ hostId: 'attic', id: volume.name })).rejects.toMatchObject({ status: 400 })
    expect(orchestratorPlatformClient.getPlatformVolume).not.toHaveBeenCalled()
  })
})
