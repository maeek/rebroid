import { beforeEach, expect, it, vi } from 'vitest'
import { orchestratorEgressGatewaysClient } from '@/server/orchestrator/egress-gateways/client'
import { orchestratorSettingsClient } from '@/server/orchestrator/settings/client'
import { readFeatureManifest } from '@/server/orchestrator/settings/feature-manifest-cache'
import { loadOverviewAlertInputs } from './overview-alerts'

vi.mock('@/server/auth/authorization', () => ({ requireAdmin: vi.fn() }))
vi.mock('@/server/orchestrator/alerts/client', () => ({ orchestratorAlertsClient: { open: vi.fn() } }))
vi.mock('@/server/orchestrator/backups/client', () => ({ orchestratorBackupsClient: { listJobs: vi.fn() } }))
vi.mock('@/server/orchestrator/diagnostics/client', () => ({
  orchestratorDiagnosticsClient: { getSystemResources: vi.fn(), healthSummary: vi.fn() }
}))
vi.mock('@/server/orchestrator/egress-gateways/client', () => ({ orchestratorEgressGatewaysClient: { list: vi.fn() } }))
vi.mock('@/server/orchestrator/settings/client', () => ({ orchestratorSettingsClient: { listAiProviders: vi.fn() } }))
vi.mock('@/server/orchestrator/settings/feature-manifest-cache', () => ({ readFeatureManifest: vi.fn() }))

const features = (effective: boolean) =>
  vi.mocked(readFeatureManifest, { partial: true, deep: true }).mockResolvedValue({
    features: [
      { key: 'feature.ai', effective },
      { key: 'feature.egress-gateways', effective }
    ]
  })

beforeEach(() => {
  vi.clearAllMocks()
  const billingIssue = { code: 'insufficient_quota', observedAt: '2026-01-01T00:00:00.000Z' }
  vi.mocked(orchestratorSettingsClient.listAiProviders).mockResolvedValue([{ id: 'openai', billingIssue }] as never)
  vi.mocked(orchestratorEgressGatewaysClient.list).mockResolvedValue({
    availability: { available: true },
    gateways: [{ id: 'vpn', name: 'VPN', state: 'connected' }]
  } as never)
})

it('reads AI billing and egress gateways while their features are on', async () => {
  features(true)
  expect(await loadOverviewAlertInputs()).toMatchObject({
    aiBillingIssues: [{ providerId: 'openai' }],
    egressGateways: [{ id: 'vpn' }]
  })
})
