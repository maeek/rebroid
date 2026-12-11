import { beforeEach, expect, it, vi } from 'vitest'
import { searchWorkspacePage } from './page-search'

const sources = vi.hoisted(() => ({
  manifest: vi.fn(),
  listGrid: vi.fn(),
  containers: vi.fn(),
  networks: vi.fn()
}))
vi.mock('@/server/orchestrator/features', () => ({ loadFeatureFlags: sources.manifest }))
vi.mock('@/server/orchestrator/automations/client', () => ({
  orchestratorAutomationsClient: { listGrid: sources.listGrid }
}))
vi.mock('@/server/orchestrator/platform/container-actions', () => ({
  listPlatformContainersGridAction: sources.containers
}))
vi.mock('@/server/orchestrator/platform/network-actions', () => ({ listPlatformNetworksGridAction: sources.networks }))

const admin = { ownerUserId: 'admin', permissions: {}, isPlatformAdmin: true, quotas: {} } as never
const operator = {
  ownerUserId: 'operator',
  permissions: { 'automations:manage': true },
  isPlatformAdmin: false,
  quotas: {}
} as never

beforeEach(() => {
  sources.manifest.mockResolvedValue({ features: [{ key: 'feature.workflows', effective: true }] })
})

it('lists the first page of matching containers and networks with links to their details', async () => {
  sources.containers.mockResolvedValue({
    items: [
      { id: 'c/1', names: ['scanner'], shortId: 'c1', image: 'redroid' },
      { id: 'c2', names: [], shortId: 'c2', image: 'redroid' }
    ]
  })
  sources.networks.mockResolvedValue({ items: [{ id: 'n1', name: 'scanner-net', driver: 'bridge' }] })

  await expect(searchWorkspacePage(admin, { pathname: '/runtime/containers', params: '', q: 'scan' })).resolves.toEqual(
    [
      { area: 'Containers', title: 'scanner', detail: 'redroid', href: '/runtime/containers/c%2F1' },
      { area: 'Containers', title: 'c2', detail: 'redroid', href: '/runtime/containers/c2' }
    ]
  )
  expect(sources.containers).toHaveBeenCalledWith(expect.objectContaining({ q: 'scan' }))
  await expect(searchWorkspacePage(admin, { pathname: '/runtime/networks', params: '', q: 'scan' })).resolves.toEqual([
    { area: 'Networks', title: 'scanner-net', detail: 'bridge', href: '/runtime/networks/n1' }
  ])
})

it('searches the workflow catalog for the signed-in owner', async () => {
  sources.listGrid.mockResolvedValue({ items: [{ id: 'w 1', name: 'Scan', description: '' }] })

  await expect(
    searchWorkspacePage(operator, { pathname: '/automations', params: 'tag=alpha&page=4', q: 'scan' })
  ).resolves.toEqual([{ area: 'Workflows', title: 'Scan', detail: 'Workflow', href: '/automations/w%201' }])
  expect(sources.listGrid).toHaveBeenCalledWith(
    'operator',
    expect.objectContaining({ q: 'scan', tag: 'alpha', page: 1, pageSize: 8 })
  )
})

it('reports workflow search as unavailable when feature flags cannot load', async () => {
  sources.manifest.mockResolvedValue(null)

  await expect(
    searchWorkspacePage(operator, { pathname: '/automations', params: '', q: 'scan' })
  ).rejects.toMatchObject({
    code: 'upstream_unavailable',
    status: 503
  })
  expect(sources.listGrid).not.toHaveBeenCalled()
})
