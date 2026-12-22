import { beforeEach, describe, expect, it, vi } from 'vitest'
import { requireAdmin } from '@/server/auth/authorization'
import { orchestratorAppCatalogClient } from '@/server/orchestrator/applications/catalog-client'
import { orchestratorAutomationsClient } from '@/server/orchestrator/automations/client'
import { readFeatureManifest } from '@/server/orchestrator/settings/feature-manifest-cache'
import { getPlatformOperations } from './operations-query'

vi.mock('@/server/auth/authorization', () => ({ requireAdmin: vi.fn() }))
vi.mock('@/server/orchestrator/settings/feature-manifest-cache', () => ({ readFeatureManifest: vi.fn() }))
vi.mock('@/server/orchestrator/applications/catalog-client', () => ({
  orchestratorAppCatalogClient: { listApplicationGallery: vi.fn() }
}))
vi.mock('@/server/orchestrator/automations/client', () => ({
  orchestratorAutomationsClient: { listActiveRuns: vi.fn() }
}))
const admin = { id: 'owner', effectivePermissions: {} } as Awaited<ReturnType<typeof requireAdmin>>
const runFields = { targetDeviceId: 'app', targetKind: 'managed' as const, createdAt: '2026-01-01T00:00:00.000Z' }
beforeEach(() => {
  vi.mocked(requireAdmin).mockResolvedValue(admin)
  vi.mocked(readFeatureManifest).mockRejectedValue(new Error('unreadable'))
})
describe('getPlatformOperations', () => {
  it('rejects access before reading any platform resources', async () => {
    vi.mocked(requireAdmin).mockRejectedValue(new Error('Forbidden'))
    await expect(getPlatformOperations()).rejects.toThrow('Forbidden')
    expect(orchestratorAppCatalogClient.listApplicationGallery).not.toHaveBeenCalled()
    expect(orchestratorAutomationsClient.listActiveRuns).not.toHaveBeenCalled()
  })
  it('counts failures and all in-progress apps including stopping apps', async () => {
    const apps = Array.from({ length: 16 }, (_, index) => ({
      id: `app-${index}`,
      name: `App ${index}`,
      updatedAt: new Date(index * 1000).toISOString(),
      status: index < 8 ? 'error' : 'provisioning',
      lifecycleStage: 'queued'
    }))
    vi.mocked(orchestratorAppCatalogClient.listApplicationGallery).mockResolvedValue([
      ...apps,
      {
        id: 'stopping',
        name: 'Stopping app',
        updatedAt: new Date(20_000).toISOString(),
        status: 'running',
        lifecycleStage: 'stopping'
      }
    ] as Awaited<ReturnType<typeof orchestratorAppCatalogClient.listApplicationGallery>>)
    const result = await getPlatformOperations()
    expect(result).toMatchObject({
      failedCount: 8,
      pendingCount: 9,
      runningCount: 1,
      deviceCount: 17,
      activeRunCount: null,
      workflowCatalogAvailable: false
    })
    expect(result).not.toHaveProperty('failedApps')
    expect(result).not.toHaveProperty('pendingApps')
    expect(orchestratorAutomationsClient.listActiveRuns).not.toHaveBeenCalled()
  })

  it('counts the same owned, queued and running workflows as the active view', async () => {
    vi.mocked(requireAdmin).mockResolvedValue({
      ...admin,
      effectivePermissions: { ...admin.effectivePermissions, 'automations:run': true, 'automations:manage': true }
    })
    vi.mocked(orchestratorAppCatalogClient.listApplicationGallery).mockResolvedValue([])
    vi.mocked(orchestratorAutomationsClient.listActiveRuns).mockResolvedValue([
      { ...runFields, id: 'queued', automationId: 'workflow', status: 'queued', workflowName: 'Inventory' },
      { ...runFields, id: 'running', automationId: 'workflow', status: 'running', workflowName: 'Inventory' },
      { ...runFields, id: 'ai-run', automationId: 'ephemeral-ai-run', status: 'running', workflowName: null }
    ])

    await expect(getPlatformOperations()).resolves.toMatchObject({
      failedCount: 0,
      pendingCount: 0,
      activeRunCount: 2,
      activeRuns: [
        { name: 'Inventory', impact: 'Queued', href: '/automations/workflows/workflow/runs/queued' },
        { name: 'Inventory', impact: 'Running', href: '/automations/workflows/workflow/runs/running' }
      ]
    })
    expect(orchestratorAutomationsClient.listActiveRuns).toHaveBeenCalledWith('owner')
  })

  it('keeps app counts available when workflows are disabled', async () => {
    vi.mocked(requireAdmin).mockResolvedValue({
      ...admin,
      effectivePermissions: { ...admin.effectivePermissions, 'automations:run': true, 'automations:manage': true }
    })
    vi.mocked(orchestratorAppCatalogClient.listApplicationGallery).mockResolvedValue([])
    vi.mocked(orchestratorAutomationsClient.listActiveRuns).mockResolvedValue([
      { ...runFields, id: 'ai-run', automationId: 'ephemeral-ai-run', status: 'running', workflowName: null },
      { ...runFields, id: 'queued', automationId: 'workflow', status: 'queued', workflowName: null }
    ])

    await expect(getPlatformOperations()).resolves.toMatchObject({
      failedCount: 0,
      pendingCount: 0,
      activeRunCount: 1,
      activeRuns: [{ name: 'Workflow run' }],
      workflowCatalogAvailable: false
    })
  })
})
