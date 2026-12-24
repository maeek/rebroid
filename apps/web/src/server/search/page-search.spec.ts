import { beforeEach, expect, it, vi } from 'vitest'
import { searchWorkspacePage } from './page-search'
import { pageSearchSources } from './sources'

const sources = vi.hoisted(() => ({
  manifest: vi.fn(),
  listGrid: vi.fn(),
  containers: vi.fn(),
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
vi.mock('@/server/orchestrator/platform/container-actions', () => ({
  listPlatformContainersGridAction: sources.containers
}))
vi.mock('@/server/orchestrator/platform/network-actions', () => ({ listPlatformNetworksGridAction: sources.networks }))
vi.mock('@/server/orchestrator/platform/volume-reads', () => ({ readPlatformVolumesGrid: sources.volumes }))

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

  await expect(
    searchWorkspacePage(admin, { pathname: '/admin/docker/containers', params: '', q: 'scan' })
  ).resolves.toEqual([
    { area: 'Containers', title: 'scanner', detail: 'redroid', href: '/admin/docker/containers/c%2F1' },
    { area: 'Containers', title: 'c2', detail: 'redroid', href: '/admin/docker/containers/c2' }
  ])
  expect(sources.containers).toHaveBeenCalledWith(expect.objectContaining({ q: 'scan' }))
  await expect(
    searchWorkspacePage(admin, { pathname: '/admin/docker/networks', params: '', q: 'scan' })
  ).resolves.toEqual([{ area: 'Networks', title: 'scanner-net', detail: 'bridge', href: '/admin/docker/networks/n1' }])
})

it('links matching volumes to their own pages', async () => {
  sources.volumes.mockResolvedValue({
    items: [
      { name: 'rebroid-data-1', driver: 'local', applicationId: 'app 1', applicationName: 'Pixel', orphaned: false },
      { name: 'scratch', driver: 'local', applicationId: null, applicationName: null, orphaned: false }
    ]
  })

  await expect(
    searchWorkspacePage(admin, { pathname: '/admin/docker/volumes', params: '', q: 'data' })
  ).resolves.toEqual([
    { area: 'Volumes', title: 'rebroid-data-1', detail: 'Pixel', href: '/admin/docker/volumes/rebroid-data-1' },
    { area: 'Volumes', title: 'scratch', detail: 'local', href: '/admin/docker/volumes/scratch' }
  ])
  expect(sources.volumes).toHaveBeenCalledWith(expect.objectContaining({ q: 'data' }))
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
