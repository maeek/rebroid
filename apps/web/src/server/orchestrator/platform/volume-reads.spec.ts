import { beforeEach, describe, expect, it, vi } from 'vitest'
import { requireAdmin } from '@/server/auth/authorization'
import { orchestratorAppCatalogClient } from '../applications/catalog-client'
import { orchestratorPlatformClient } from './client'
import { readPlatformVolumeDetails, readPlatformVolumesGrid } from './volume-reads'
import type { DockerHost, PlatformVolume } from '@/shared/contracts/platform'

vi.mock('server-only', () => ({}))
vi.mock('next-intl/server', async () => {
  const { createTranslator } = await import('next-intl')
  const { loadMessages } = await import('@/i18n/load-messages')
  return {
    getTranslations: (namespace?: string) =>
      Promise.resolve(createTranslator({ locale: 'en', messages: loadMessages('en'), namespace: namespace as never }))
  }
})
vi.mock('@/server/auth/authorization', () => ({ requireAdmin: vi.fn() }))
vi.mock('@/server/orchestrator/settings/feature-manifest-cache', () => ({ readFeatureManifest: vi.fn() }))
vi.mock('../applications/catalog-client', () => ({
  orchestratorAppCatalogClient: { listApplicationSummaries: vi.fn() }
}))
vi.mock('./client', () => ({
  orchestratorPlatformClient: { getPlatformVolume: vi.fn(), listDockerHosts: vi.fn(), listPlatformVolumes: vi.fn() }
}))

const host = (id: string, name: string): DockerHost => ({
  id,
  name,
  isLocal: id === 'local',
  state: 'connected',
  reason: null,
  since: null,
  engine: null
})
const attic = host('0b6f8a52-3c1e-4d7a-9f10-2e5b7c8d9a01', 'Attic')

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
  vi.mocked(orchestratorPlatformClient.listDockerHosts)
    .mockReset()
    .mockResolvedValue([host('local', 'This host')])
})

describe('readPlatformVolumesGrid', () => {
  it('checks authorization before reading anything', async () => {
    vi.mocked(requireAdmin).mockRejectedValue(new Error('Forbidden'))

    await expect(readPlatformVolumesGrid()).rejects.toThrow('Forbidden')
    expect(orchestratorPlatformClient.listDockerHosts).not.toHaveBeenCalled()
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

    await expect(read).resolves.toMatchObject({
      items: [{ name: 'rebroid-data-1', applicationName: 'Pixel', hostId: 'local', hostName: 'This machine' }],
      hosts: [{ id: 'local', name: 'This machine' }],
      unavailableHosts: []
    })
  })

  it('still lists volumes when device names cannot be read', async () => {
    vi.mocked(orchestratorPlatformClient.listPlatformVolumes).mockResolvedValue([volume])
    vi.mocked(orchestratorAppCatalogClient.listApplicationSummaries).mockRejectedValue(new Error('down'))

    await expect(readPlatformVolumesGrid()).resolves.toMatchObject({
      items: [{ name: 'rebroid-data-1', applicationName: null }]
    })
  })

  it('names no device on another host, though a volume there has the same name', async () => {
    vi.mocked(orchestratorPlatformClient.listDockerHosts).mockResolvedValue([host('local', 'This host'), attic])
    vi.mocked(orchestratorPlatformClient.listPlatformVolumes).mockResolvedValue([volume])
    vi.mocked(orchestratorAppCatalogClient.listApplicationSummaries).mockResolvedValue([
      { id: 'app-1', name: 'Pixel' }
    ] as never)

    const { items } = await readPlatformVolumesGrid()
    expect(items.map(({ hostName, applicationName }) => [hostName, applicationName])).toEqual([
      ['Attic', undefined],
      ['This machine', 'Pixel']
    ])
    expect(orchestratorAppCatalogClient.listApplicationSummaries).toHaveBeenCalledOnce()
  })
})

describe('readPlatformVolumeDetails', () => {
  it('reads a volume of another host without the device names', async () => {
    const details = { volume, inspect: {}, relatedContainers: [] }
    vi.mocked(orchestratorPlatformClient.getPlatformVolume).mockResolvedValue(details)
    await expect(readPlatformVolumeDetails({ hostId: attic.id, id: volume.name })).resolves.toEqual(details)
    expect(orchestratorPlatformClient.getPlatformVolume).toHaveBeenCalledWith(attic.id, volume.name)
    expect(orchestratorAppCatalogClient.listApplicationSummaries).not.toHaveBeenCalled()
  })

  it('refuses a host that cannot exist before any request', async () => {
    vi.mocked(orchestratorPlatformClient.getPlatformVolume).mockClear()
    await expect(readPlatformVolumeDetails({ hostId: 'attic', id: volume.name })).rejects.toMatchObject({ status: 400 })
    expect(orchestratorPlatformClient.getPlatformVolume).not.toHaveBeenCalled()
  })
})
