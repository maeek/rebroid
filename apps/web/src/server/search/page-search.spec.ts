import { beforeEach, expect, it, vi } from 'vitest'
import { searchWorkspacePage } from './page-search'
import { pageSearchSources } from './sources'

const sources = vi.hoisted(() => ({
  manifest: vi.fn(),
  listGrid: vi.fn(),
  containers: vi.fn(),
  images: vi.fn(),
  networks: vi.fn(),
  volumes: vi.fn()
}))
vi.mock('next-intl/server', async () => {
  const { createTranslator } = await import('next-intl')
  const { loadMessages } = await import('@/i18n/load-messages')
  return {
    getTranslations: (namespace?: string) =>
      Promise.resolve(createTranslator({ locale: 'en', messages: loadMessages('en'), namespace: namespace as never }))
  }
})
vi.mock('@/server/orchestrator/features', () => ({ loadFeatureFlags: sources.manifest }))
vi.mock('@/server/orchestrator/automations/client', () => ({
  orchestratorAutomationsClient: { listGrid: sources.listGrid }
}))
vi.mock('@/server/orchestrator/platform/inventory-reads', () => ({
  readPlatformContainers: sources.containers,
  readPlatformImages: sources.images,
  readPlatformNetworks: sources.networks,
  readPlatformVolumes: sources.volumes
}))

const admin = { ownerUserId: 'admin', permissions: {}, isPlatformAdmin: true, quotas: {} } as never
const operator = {
  ownerUserId: 'operator',
  permissions: { 'automations:manage': true },
  isPlatformAdmin: false,
  quotas: {}
} as never

const local = { hostId: 'local', hostName: 'This machine' }
const lab = { hostId: '0d3f6a52-7c1e-4b88-9a55-2f6f4c1d7e90', hostName: 'Lab' }
const image = {
  id: 'sha256:abc',
  shortId: 'abc',
  repoTags: ['scanner:latest'],
  repoDigests: [],
  labels: {},
  applications: [],
  createdAt: '2026-12-01T10:00:00.000Z'
}
const hostsOf = (...hosts: (typeof local)[]) => hosts.map(({ hostId, hostName }) => ({ id: hostId, name: hostName }))

beforeEach(() => {
  sources.manifest.mockResolvedValue({ features: [{ key: 'feature.workflows', effective: true }] })
})

it('lists the first page of matching containers and networks with links to their details', async () => {
  sources.containers.mockResolvedValue({
    hosts: hostsOf(local),
    rows: [
      { ...local, id: 'c2', names: [], shortId: 'c2', image: 'scanner:1', state: 'running', labels: {}, networks: [] },
      { ...local, id: 'c3', names: ['web'], shortId: 'c3', image: 'nginx', state: 'running', labels: {}, networks: [] },
      {
        ...local,
        id: 'c/1',
        names: ['scanner'],
        shortId: 'c1',
        image: 'redroid',
        state: 'running',
        labels: {},
        networks: []
      }
    ]
  })
  sources.networks.mockResolvedValue({
    hosts: hostsOf(local),
    rows: [{ ...local, id: 'n1', name: 'scanner-net', driver: 'bridge', subnets: [], gateways: [], containers: [] }]
  })

  await expect(
    searchWorkspacePage(admin, { pathname: '/admin/docker/containers', params: '', q: 'scan' })
  ).resolves.toEqual([
    { area: 'Containers', title: 'c2', detail: 'scanner:1', href: '/admin/docker/containers/local/c2' },
    { area: 'Containers', title: 'scanner', detail: 'redroid', href: '/admin/docker/containers/local/c%2F1' }
  ])
  await expect(
    searchWorkspacePage(admin, { pathname: '/admin/docker/networks', params: '', q: 'scan' })
  ).resolves.toEqual([
    { area: 'Networks', title: 'scanner-net', detail: 'bridge', href: '/admin/docker/networks/local/n1' }
  ])
})

it('links matching volumes to their own pages', async () => {
  const volume = { ...local, driver: 'local', applicationId: null, applicationName: null, containers: [], size: {} }
  sources.volumes.mockResolvedValue({
    hosts: hostsOf(local),
    rows: [
      { ...volume, name: 'rebroid-data-1', applicationId: 'app 1', applicationName: 'Pixel' },
      { ...volume, name: 'scratch-data' },
      { ...volume, name: 'other' }
    ]
  })

  await expect(
    searchWorkspacePage(admin, { pathname: '/admin/docker/volumes', params: '', q: 'data' })
  ).resolves.toEqual([
    { area: 'Volumes', title: 'rebroid-data-1', detail: 'Pixel', href: '/admin/docker/volumes/local/rebroid-data-1' },
    { area: 'Volumes', title: 'scratch-data', detail: 'local', href: '/admin/docker/volumes/local/scratch-data' }
  ])
})

it('names the host of equal results and links each to its own host', async () => {
  sources.images.mockResolvedValue({
    hosts: hostsOf(local, lab),
    rows: [
      { ...local, ...image },
      { ...lab, ...image }
    ]
  })

  await expect(
    searchWorkspacePage(admin, { pathname: '/admin/docker/images', params: '', q: 'scan' })
  ).resolves.toEqual([
    {
      area: 'Images',
      title: 'scanner:latest',
      detail: 'abc · Lab',
      href: `/admin/docker/images/${lab.hostId}/sha256%3Aabc`
    },
    {
      area: 'Images',
      title: 'scanner:latest',
      detail: 'abc · This machine',
      href: '/admin/docker/images/local/sha256%3Aabc'
    }
  ])
})

it('searches the workflow catalog for the signed-in owner', async () => {
  sources.listGrid.mockResolvedValue({ items: [{ id: 'w 1', name: 'Scan', description: '' }] })

  await expect(
    searchWorkspacePage(operator, { pathname: '/automations/workflows', params: 'tag=alpha&page=4', q: 'scan' })
  ).resolves.toEqual([{ area: 'Workflows', title: 'Scan', detail: 'Workflow', href: '/automations/workflows/w%201' }])
  expect(sources.listGrid).toHaveBeenCalledWith(
    'operator',
    expect.objectContaining({ q: 'scan', tag: 'alpha', page: 1, pageSize: 8 })
  )
})

it('reports workflow search as unavailable when feature flags cannot load', async () => {
  sources.manifest.mockResolvedValue(null)

  await expect(
    searchWorkspacePage(operator, { pathname: '/automations/workflows', params: '', q: 'scan' })
  ).rejects.toMatchObject({
    code: 'upstream_unavailable',
    status: 503
  })
  expect(sources.listGrid).not.toHaveBeenCalled()
})

it('refuses a page without a searchable list, and one that no source covers, in the same way', async () => {
  const refused = { code: 'not_found', status: 404, message: 'This page has no searchable list.' }
  await expect(
    searchWorkspacePage(admin, { pathname: '/admin/docker/containers/c1', params: '', q: 'scan' })
  ).rejects.toMatchObject(refused)

  for (const source of pageSearchSources) vi.spyOn(source, 'matches').mockReturnValue(false)
  await expect(
    searchWorkspacePage(admin, { pathname: '/admin/docker/containers', params: '', q: 'scan' })
  ).rejects.toMatchObject(refused)
  expect(sources.containers).not.toHaveBeenCalled()
})

it('reads Docker pages only for a platform administrator', async () => {
  await expect(
    searchWorkspacePage(operator, { pathname: '/admin/docker/containers', params: '', q: 'scan' })
  ).rejects.toMatchObject({ status: 403 })
  expect(sources.containers).not.toHaveBeenCalled()
})

it('passes on the failure of the list it searches', async () => {
  const error = new Error('Docker does not answer.')
  sources.networks.mockRejectedValue(error)

  await expect(searchWorkspacePage(admin, { pathname: '/admin/docker/networks', params: '', q: 'scan' })).rejects.toBe(
    error
  )
})
