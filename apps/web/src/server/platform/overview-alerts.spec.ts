import { beforeEach, expect, it, vi } from 'vitest'
import { orchestratorAlertsClient } from '@/server/orchestrator/alerts/client'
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

it('asks for neither AI providers nor egress gateways while their features are off', async () => {
  features(false)
  expect(await loadOverviewAlertInputs()).toMatchObject({ aiBillingIssues: null, egressGateways: null })
  expect(orchestratorSettingsClient.listAiProviders).not.toHaveBeenCalled()
  expect(orchestratorEgressGatewaysClient.list).not.toHaveBeenCalled()
})

it.each([
  ['Docker is on without an engine', { enabled: true, supported: false }, true],
  ['Docker is on with an engine', { enabled: true, supported: true }, false],
  ['an administrator turned Docker off', { enabled: false, supported: false }, false],
  ['the flags could not be read', null, false]
])('reports a missing engine only when one is expected: %s', async (_case, docker, engineMissing) => {
  const manifest = vi.mocked(readFeatureManifest, { partial: true, deep: true })
  if (docker) {
    manifest.mockResolvedValue({
      features: [{ key: 'feature.docker', effective: docker.enabled && docker.supported, ...docker }]
    })
  } else {
    manifest.mockRejectedValue(new Error('unreachable'))
  }
  expect(await loadOverviewAlertInputs()).toMatchObject({ engineMissing })
})

it('leaves out alerts that could not be read, and keeps the rest', async () => {
  features(true)
  const open = vi.mocked(orchestratorAlertsClient.open)
  open.mockResolvedValueOnce({ open: [{ id: 'cpu' }] } as never)
  expect(await loadOverviewAlertInputs()).toMatchObject({ openAlerts: [{ id: 'cpu' }] })
  open.mockRejectedValueOnce(new Error('unreachable'))
  expect(await loadOverviewAlertInputs()).toMatchObject({ openAlerts: null, egressGateways: [{ id: 'vpn' }] })
})
