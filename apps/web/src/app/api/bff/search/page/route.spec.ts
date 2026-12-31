import { beforeEach, describe, expect, it, vi } from 'vitest'
import { POST } from './route'

const sources = vi.hoisted(() => ({
  account: vi.fn(),
  manifest: vi.fn(),
  listGrid: vi.fn(),
  listTriggersGrid: vi.fn(),
  searchRunHistory: vi.fn(),
  targets: vi.fn(),
  containers: vi.fn(),
  images: vi.fn(),
  networks: vi.fn()
}))

vi.mock('next-intl/server', async () => {
  const { createTranslator } = await import('next-intl')
  const { loadMessages } = await import('@/i18n/load-messages')
  return {
    getTranslations: (namespace?: string) =>
      Promise.resolve(createTranslator({ locale: 'en', messages: loadMessages('en'), namespace: namespace as never }))
  }
})
vi.mock('@/server/http/route-handler', () => ({ runRouteHandler: (fn: () => Promise<unknown>) => fn() }))
vi.mock('@/server/orchestrator/current-user', () => ({ getCurrentUserContext: sources.account }))
vi.mock('@/server/orchestrator/features', () => ({ loadFeatureFlags: sources.manifest }))
vi.mock('@/server/orchestrator/automations/client', () => ({ orchestratorAutomationsClient: sources }))
vi.mock('@/server/orchestrator/automations/workflow-device-options', () => ({
  listWorkflowMachines: sources.targets
}))
vi.mock('@/server/orchestrator/platform/inventory-reads', () => ({
  readPlatformContainers: sources.containers,
  readPlatformImages: sources.images,
  readPlatformNetworks: sources.networks
}))

const search = (pathname: string, params = '', q = 'scanner') =>
  POST(
    new Request('https://localhost/api/bff/search/page', {
      method: 'POST',
      body: JSON.stringify({ pathname, params, q })
    })
  )

beforeEach(() => {
  sources.account.mockResolvedValue({
    ownerUserId: 'signed-in',
    permissions: { 'automations:manage': true },
    isPlatformAdmin: false
  })
  sources.manifest.mockResolvedValue({ features: [{ key: 'feature.workflows', effective: true }] })
})

describe('page-scoped search', () => {
  it('searches schedules across pages using the signed-in owner and committed facets', async () => {
    sources.listTriggersGrid.mockResolvedValue({
      items: [{ id: 'early', name: 'Morning scan', automationId: 'check' }]
    })
    const rows = await search(
      '/automations/schedules',
      'page=7&pageSize=90&ownerUserId=other&q=old&enabled=false&tag=alpha'
    )
    expect(sources.listTriggersGrid).toHaveBeenCalledWith(
      'signed-in',
      expect.objectContaining({ q: 'scanner', page: 1, pageSize: 8, enabled: 'false', tag: 'alpha' })
    )
    expect(rows).toEqual([
      {
        area: 'Schedules',
        title: 'Morning scan',
        detail: 'Schedule',
        href: '/automations/workflows/check#schedule-early'
      }
    ])
  })

  it('binds history to the workflow and permits matches against the visible device name', async () => {
    sources.targets.mockResolvedValue([
      { kind: 'managed', id: 'dev', name: 'Packing scanner' },
      { kind: 'virtual-machine', hostId: 'lab', id: 'uuid', name: 'Scanner server' }
    ])
    sources.searchRunHistory.mockResolvedValue({
      items: [
        { id: 'r', automationId: 'w', targetKind: 'managed', targetDeviceId: 'dev', status: 'success' },
        {
          id: 'v',
          automationId: 'w',
          targetKind: 'virtual-machine',
          targetHostId: 'lab',
          targetDeviceId: 'uuid',
          status: 'failed'
        }
      ]
    })
    expect(await search('/automations/workflows/w/runs', 'status=success')).toEqual([
      { area: 'Runs', title: 'Run r', detail: 'Packing scanner · success', href: '/automations/workflows/w/runs/r' },
      { area: 'Runs', title: 'Run v', detail: 'Scanner server · failed', href: '/automations/workflows/w/runs/v' }
    ])
    expect(sources.searchRunHistory).toHaveBeenCalledWith(
      'signed-in',
      'w',
      expect.objectContaining({ q: 'scanner', status: 'success', pageSize: 8 }),
      { matchingTargetIds: ['dev'], matchingVirtualMachines: [{ hostId: 'lab', uuid: 'uuid' }] }
    )
  })

  it.each([
    ['/automations/workflows/w/runs/specific', ''],
    ['/automations/workflows/%2e%2e/runs', ''],
    ['/admin/docker/images/remove', ''],
    ['https://elsewhere.test/automations', '']
  ])('rejects unsupported views before querying sources', async (path, params) => {
    await expect(search(path, params)).rejects.toMatchObject({ status: 404 })
    expect(sources.manifest).not.toHaveBeenCalled()
    expect(sources.images).not.toHaveBeenCalled()
  })

  it('requires workflow management permission and the effective feature gate', async () => {
    sources.account.mockResolvedValueOnce({ ownerUserId: 'signed-in', permissions: { 'automations:run': true } })
    await expect(search('/automations/workflows')).rejects.toMatchObject({ status: 403 })
    sources.manifest.mockResolvedValue({ features: [{ key: 'feature.workflows', effective: false }] })
    await expect(search('/automations/runs')).rejects.toMatchObject({ status: 404 })
    expect(sources.listGrid).not.toHaveBeenCalled()
    expect(sources.searchRunHistory).not.toHaveBeenCalled()
  })

  it('checks administration access before querying runtime and applies the filters of the page', async () => {
    await expect(search('/admin/docker/images', 'ownership=all')).rejects.toMatchObject({ status: 403 })
    expect(sources.images).not.toHaveBeenCalled()
    sources.account.mockResolvedValue({ ownerUserId: 'admin', permissions: {}, isPlatformAdmin: true })
    sources.images.mockResolvedValue({
      hosts: [{ id: 'local', name: 'This machine' }],
      rows: ['arm64', 'x86_64'].map(architecture => ({
        id: `sha256:${architecture}`,
        shortId: architecture,
        repoTags: ['scanner:latest'],
        repoDigests: [],
        labels: {},
        applications: [],
        createdAt: '2026-12-01T10:00:00.000Z',
        runtimeMetadata: {
          runtimeKind: 'redroid',
          androidVersion: '16',
          architecture,
          gmsMode: 'none',
          signatureSpoofing: 'not_applicable'
        },
        hostId: 'local',
        hostName: 'This machine'
      }))
    })
    expect(await search('/admin/docker/images', 'architecture=arm64')).toEqual([
      { area: 'Images', title: 'scanner:latest', detail: 'arm64', href: '/admin/docker/images/local/sha256%3Aarm64' }
    ])
  })
})
