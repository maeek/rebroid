import { beforeEach, describe, expect, it, vi } from 'vitest'
import { requireAdmin } from '@/server/auth/authorization'
import { platformContainersGridResult } from '@/shared/model/platform/platform-grid-utils'
import { orchestratorAppCatalogClient } from '../applications/catalog-client'
import { resolveContainerApplicationNames } from './container-application-names'
import type { OnDockerHost, PlatformContainer } from '@/shared/contracts/platform'

vi.mock('@/server/auth/authorization', () => ({ requireAdmin: vi.fn() }))
vi.mock('@/server/orchestrator/settings/feature-manifest-cache', () => ({ readFeatureManifest: vi.fn() }))
vi.mock('../applications/catalog-client', () => ({
  orchestratorAppCatalogClient: { listApplicationSummaries: vi.fn() }
}))
const container: OnDockerHost<PlatformContainer> = {
  hostId: 'local',
  hostName: 'This host',
  id: 'container',
  shortId: 'short',
  names: ['Worker'],
  applicationId: 'app-id',
  image: 'runtime',
  imageId: 'image',
  state: 'running',
  status: 'Up',
  managed: true,
  orphaned: false,
  component: 'runtime',
  networks: [],
  ports: [],
  labels: {},
  command: 'boot',
  createdAt: '2026-01-01'
}

beforeEach(() => {
  vi.mocked(requireAdmin).mockResolvedValue(undefined as never)
  vi.mocked(orchestratorAppCatalogClient.listApplicationSummaries).mockReset()
})

describe('container application names', () => {
  it('checks authorization before reading names', async () => {
    vi.mocked(requireAdmin).mockRejectedValue(new Error('Forbidden'))
    await expect(resolveContainerApplicationNames('local', [container])).rejects.toThrow('Forbidden')
    expect(orchestratorAppCatalogClient.listApplicationSummaries).not.toHaveBeenCalled()
  })

  it('resolves a whole dataset in one lookup and retains missing references', async () => {
    vi.mocked(orchestratorAppCatalogClient.listApplicationSummaries).mockResolvedValue([
      { id: 'app-id', name: 'Inventory worker' }
    ] as Awaited<ReturnType<typeof orchestratorAppCatalogClient.listApplicationSummaries>>)
    const result = await resolveContainerApplicationNames('local', [
      container,
      { ...container, id: 'other', applicationId: 'deleted' }
    ])
    expect(result[0]).toMatchObject({ applicationId: 'app-id', applicationName: 'Inventory worker' })
    expect(result[1]).toMatchObject({ applicationId: 'deleted', applicationName: null })
    expect(orchestratorAppCatalogClient.listApplicationSummaries).toHaveBeenCalledOnce()
    expect(platformContainersGridResult(result, { q: 'Inventory worker' }).items).toHaveLength(1)
    expect(platformContainersGridResult(result).facets.applicationNames).toEqual({ 'app-id': 'Inventory worker' })
  })

  it('gives no device name to the containers of another host', async () => {
    const remote = { ...container, hostId: '0b6f8a52-3c1e-4d7a-9f10-2e5b7c8d9a01', hostName: 'Attic' }
    await expect(resolveContainerApplicationNames(remote.hostId, [remote])).resolves.toEqual([remote])
    expect(orchestratorAppCatalogClient.listApplicationSummaries).not.toHaveBeenCalled()
  })

  it('retains the complete naturally ordered filters when ownership, relationship and text searches narrow the rows', () => {
    const networks = ['net10', 'net02', 'net2', 'Nét1', 'Ne\u0301t1', '', 'net10']
    const rows = networks.map((network, index) => ({
      ...container,
      id: String(index),
      managed: index < 3,
      orphaned: index === 4,
      applicationName: 'Inventory worker',
      networks: [network]
    }))
    const result = platformContainersGridResult(rows, {
      ownership: 'managed',
      network: 'net10',
      state: 'running',
      application: 'app-id',
      image: 'runtime',
      q: '  INVENTORY worker  '
    })
    expect(result.items.map(item => item.id)).toEqual(['0'])
    expect(result.orphanedCount).toBe(1)
    expect(result.facets.networks).toEqual(
      [...new Set(networks.filter(Boolean))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
    )
  })

  it('preserves inventory when names are unavailable and skips lookup for unmanaged containers', async () => {
    vi.mocked(orchestratorAppCatalogClient.listApplicationSummaries).mockRejectedValue(new Error('Unavailable'))
    expect((await resolveContainerApplicationNames('local', [container]))[0]).toMatchObject({ applicationName: null })
    vi.mocked(orchestratorAppCatalogClient.listApplicationSummaries).mockClear()
    await resolveContainerApplicationNames('local', [{ ...container, applicationId: null }])
    expect(orchestratorAppCatalogClient.listApplicationSummaries).not.toHaveBeenCalled()
  })
})
