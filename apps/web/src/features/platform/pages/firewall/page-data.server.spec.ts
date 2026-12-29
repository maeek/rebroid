import { beforeEach, describe, expect, it, vi } from 'vitest'
import { listUsernamesById } from '@/server/auth/user-queries'
import { listVisibleApplications } from '@/server/orchestrator/applications/application-list-query'
import { getRequiredServerOrchestratorUiSettings } from '@/server/orchestrator/get-server-ui-settings'
import { OrchestratorRequestError } from '@/server/orchestrator/request'
import { orchestratorSettingsClient } from '@/server/orchestrator/settings/client'
import { defaultOrchestratorUiSettings } from '@/shared/model/settings/orchestrator-ui-settings'
import { applicationPreview } from '@/shared/testing/application-preview'
import { loadFirewallPageData } from './page-data.server'
import type { OrchestratorHealth } from '@/shared/contracts/diagnostics'
import type { FeatureFlagState } from '@/shared/contracts/feature-flags'

vi.mock('next/navigation', () => ({ unstable_rethrow: vi.fn() }))
vi.mock(import('@/server/auth/user-queries'), async importOriginal => ({
  ...(await importOriginal()),
  listUsernamesById: vi.fn()
}))
vi.mock('@/server/orchestrator/applications/application-list-query', () => ({
  listVisibleApplications: vi.fn()
}))
vi.mock('@/server/orchestrator/get-server-ui-settings', () => ({ getRequiredServerOrchestratorUiSettings: vi.fn() }))
vi.mock('@/server/orchestrator/settings/client', () => ({ orchestratorSettingsClient: { getFeatures: vi.fn() } }))

const firewall = { ok: false, status: 'offline', message: 'Firewall agent is offline.' } as const
const health = { services: { firewall } } as OrchestratorHealth
const feature = { key: 'feature.firewall', supported: true, enabled: true, effective: true } as FeatureFlagState

describe('Firewall page data', () => {
  beforeEach(() => vi.resetAllMocks())

  it('returns saved connection settings and policies with owner usernames when the agent is offline', async () => {
    vi.mocked(orchestratorSettingsClient.getFeatures).mockResolvedValue({ revision: 1, features: [feature] })
    vi.mocked(getRequiredServerOrchestratorUiSettings).mockResolvedValue(defaultOrchestratorUiSettings)
    vi.mocked(listVisibleApplications).mockResolvedValue([applicationPreview])
    vi.mocked(listUsernamesById).mockResolvedValue(new Map([['preview-owner', 'operator']]))

    const data = await loadFirewallPageData(Promise.resolve(health))
    expect(data).toMatchObject({
      initialHealth: firewall,
      initialSettings: defaultOrchestratorUiSettings.services.firewall
    })
    expect(data.initialApplications).toEqual([
      {
        id: applicationPreview.id,
        name: applicationPreview.name,
        ownerUserId: applicationPreview.ownerUserId,
        ownerUsername: 'operator',
        status: { currentStatus: applicationPreview.status.currentStatus },
        network: { policy: applicationPreview.network.policy }
      }
    ])
  })

  it('skips the policy inventory when the feature is disabled', async () => {
    vi.mocked(orchestratorSettingsClient.getFeatures).mockResolvedValue({
      revision: 1,
      features: [{ ...feature, enabled: false, effective: false }]
    })
    vi.mocked(getRequiredServerOrchestratorUiSettings).mockResolvedValue(defaultOrchestratorUiSettings)

    const data = await loadFirewallPageData(Promise.resolve(health))

    expect(listVisibleApplications).not.toHaveBeenCalled()
    expect(listUsernamesById).not.toHaveBeenCalled()
    expect(data.initialApplications).toBeUndefined()
    expect(data.initialSettings).toEqual(defaultOrchestratorUiSettings.services.firewall)
  })

  it('keeps connection settings available when loading the policy inventory fails', async () => {
    vi.mocked(orchestratorSettingsClient.getFeatures).mockResolvedValue({ revision: 1, features: [feature] })
    vi.mocked(getRequiredServerOrchestratorUiSettings).mockResolvedValue(defaultOrchestratorUiSettings)
    vi.mocked(listVisibleApplications).mockRejectedValue(new OrchestratorRequestError('offline', 503, 'policies-ref'))
    vi.mocked(listUsernamesById).mockResolvedValue(new Map())

    await expect(loadFirewallPageData(Promise.resolve(health))).resolves.toMatchObject({
      initialSettings: defaultOrchestratorUiSettings.services.firewall,
      initialApplications: undefined,
      policyFailure: { requestId: 'policies-ref' }
    })
  })
})
