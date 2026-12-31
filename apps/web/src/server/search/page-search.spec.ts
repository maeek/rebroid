import { beforeEach, expect, it, vi } from 'vitest'
import { searchWorkspacePage } from './page-search'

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

it('reads Docker pages only for a platform administrator', async () => {
  await expect(
    searchWorkspacePage(operator, { pathname: '/admin/docker/containers', params: '', q: 'scan' })
  ).rejects.toMatchObject({ status: 403 })
  expect(sources.containers).not.toHaveBeenCalled()
})
