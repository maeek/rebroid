import { beforeEach, describe, expect, it, vi } from 'vitest'
import { PublicActionError } from '@/server/errors/public-action-error'
import { getSanitizedAccessibleApplication } from '@/server/orchestrator/applications/actions/common/action-helpers'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { OrchestratorRequestError } from '@/server/orchestrator/request'
import { orchestratorSettingsClient } from '@/server/orchestrator/settings/client'
import { readFeatureManifest } from '@/server/orchestrator/settings/feature-manifest-cache'
import { applicationPreview } from '@/shared/testing/application-preview'
import { getApplicationLoadingDisplaySize, getApplicationPageData } from './application-page-data.server'

vi.mock('@/server/orchestrator/applications/actions/common/action-helpers', () => ({
  getSanitizedAccessibleApplication: vi.fn()
}))
vi.mock('@/server/orchestrator/current-user', () => ({ getCurrentUserContext: vi.fn() }))
vi.mock('@/server/orchestrator/get-server-ui-settings', () => ({ getServerOrchestratorUiSettings: vi.fn() }))
vi.mock('@/server/users/owner-display-names', () => ({
  getApplicationOwnerDisplayName: vi.fn()
}))
vi.mock('@/server/app-icons/store', () => ({ getStoredAppIcon: vi.fn() }))
vi.mock('@/server/observability/logger', () => ({ logger: { error: vi.fn() } }))
vi.mock('@/server/orchestrator/settings/client', () => ({
  orchestratorSettingsClient: { listAiModelCatalog: vi.fn() }
}))
vi.mock('@/server/orchestrator/settings/feature-manifest-cache', () => ({ readFeatureManifest: vi.fn() }))

describe('Application page data failure states', () => {
  const appId = '6d8b5e09-e4bf-4568-9aa9-0572237c04d3'

  beforeEach(() => {
    vi.mocked(getCurrentUserContext).mockResolvedValue({
      permissions: {},
      ownerUserId: 'owner-1',
      isPlatformAdmin: false
    } as unknown as Awaited<ReturnType<typeof getCurrentUserContext>>)
  })

  it.each([
    new OrchestratorRequestError('App not found', 404, 'load-request-1'),
    new PublicActionError('App not found', { code: 'not_found', status: 404 }),
    new PublicActionError('Access denied', { code: 'forbidden', status: 403 })
  ])('renders the same response for missing and inaccessible apps', async error => {
    vi.mocked(getSanitizedAccessibleApplication).mockRejectedValueOnce(error)
    await expect(getApplicationPageData(appId)).resolves.toEqual({ failure: { kind: 'not-found' } })
    vi.mocked(getSanitizedAccessibleApplication).mockRejectedValueOnce(error)
    await expect(getApplicationLoadingDisplaySize(appId)).resolves.toBeNull()
  })

  it('preserves the request ID and classifies a service failure separately', async () => {
    vi.mocked(getSanitizedAccessibleApplication).mockRejectedValueOnce(
      new OrchestratorRequestError('Private cause', 503, 'load-request-2')
    )
    await expect(getApplicationPageData(appId)).resolves.toEqual({
      failure: { kind: 'unavailable', requestId: 'load-request-2' }
    })
  })

  describe('AI agent availability', () => {
    const aiRunner = { 'automations:run': true, 'automations:run-ai': true }
    const provider = { id: 'local', label: 'Local', kind: 'ollama' as const, models: [] }
    const model = { id: 'm', label: 'Model', roles: ['controller' as const], enabled: true }

    const aiFeature = (effective: boolean) =>
      vi.mocked(readFeatureManifest, { partial: true, deep: true }).mockResolvedValue({
        features: [{ key: 'feature.ai', effective }]
      })
    beforeEach(() => aiFeature(true))

    const pageData = async (permissions: Record<string, boolean>) => {
      vi.mocked(getCurrentUserContext).mockResolvedValueOnce({
        permissions,
        ownerUserId: 'owner-1',
        isPlatformAdmin: false
      } as unknown as Awaited<ReturnType<typeof getCurrentUserContext>>)
      vi.mocked(getSanitizedAccessibleApplication).mockResolvedValueOnce(applicationPreview)
      const result = await getApplicationPageData(appId)
      return result.data?.aiAgentAvailable
    }

    it('offers the agent when an enabled provider has an enabled model', async () => {
      vi.mocked(orchestratorSettingsClient.listAiModelCatalog).mockResolvedValueOnce([
        { ...provider, models: [model] }
      ] as never)
      await expect(pageData(aiRunner)).resolves.toBe(true)
    })
  })
})
