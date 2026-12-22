import { beforeEach, describe, expect, it, vi } from 'vitest'
import { loadFeatureFlags } from '@/server/orchestrator/features'
import { loadOverviewAlertInputs } from './overview-alerts'
import type { FeatureFlagManifest } from '@/shared/contracts/feature-flags'

const unread = vi.hoisted(() => () => Promise.reject(new Error('not read')))

vi.mock('@/server/auth/authorization', () => ({ requireAdmin: vi.fn() }))
vi.mock('@/server/orchestrator/features', () => ({ loadFeatureFlags: vi.fn() }))
vi.mock('@/server/orchestrator/backups/client', () => ({ orchestratorBackupsClient: { listJobs: unread } }))
vi.mock('@/server/orchestrator/diagnostics/client', () => ({
  orchestratorDiagnosticsClient: { getSystemResources: unread, healthSummary: unread }
}))
vi.mock('@/server/orchestrator/egress-gateways/client', () => ({ orchestratorEgressGatewaysClient: { list: unread } }))
vi.mock('@/server/orchestrator/settings/ai-provider-billing-query', () => ({ readAiProviderBillingIssues: unread }))

const manifest = (docker: { enabled: boolean; supported: boolean }) =>
  ({
    revision: 1,
    features: [{ key: 'feature.docker', effective: docker.enabled && docker.supported, ...docker }]
  }) as FeatureFlagManifest

describe('overview alert inputs', () => {
  beforeEach(() => vi.mocked(loadFeatureFlags).mockReset())

  it.each([
    ['Docker is on without an engine', manifest({ enabled: true, supported: false }), true],
    ['Docker is on with an engine', manifest({ enabled: true, supported: true }), false],
    ['an administrator turned Docker off', manifest({ enabled: false, supported: false }), false],
    ['the flags could not be read', null, false]
  ])('reports a missing engine only when one is expected: %s', async (_case, flags, engineMissing) => {
    vi.mocked(loadFeatureFlags).mockResolvedValue(flags)
    await expect(loadOverviewAlertInputs()).resolves.toMatchObject({ engineMissing, health: null })
  })
})
