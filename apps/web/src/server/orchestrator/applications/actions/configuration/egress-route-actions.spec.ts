import { beforeEach, describe, expect, it, vi } from 'vitest'
import { recordAuditEvent } from '@/server/audit/events'
import { getCurrentUserContext } from '../../../current-user'
import { loadFeatureFlags } from '../../../features'
import { OrchestratorRequestError } from '../../../request'
import { orchestratorAppCatalogClient } from '../../catalog-client'
import { orchestratorAppNetworkPolicyClient } from '../../network-policy-client'
import { setEgressRouteAction } from './egress-route-actions'
import type { AndroidApplication } from '@/shared/contracts/application'
import type { FeatureFlagManifest } from '@/shared/contracts/feature-flags'
import type { PermissionMap } from '@/shared/permissions/permissions'

vi.mock('@/server/observability/request-id', () => ({ getRequestId: vi.fn(() => Promise.resolve('request-1')) }))
vi.mock('next/navigation', () => ({ unstable_rethrow: vi.fn() }))
vi.mock('@/server/audit/events', () => ({ recordAuditEvent: vi.fn() }))
vi.mock('../../../current-user', () => ({ getCurrentUserContext: vi.fn() }))
vi.mock('../../../features', () => ({ loadFeatureFlags: vi.fn() }))
vi.mock('../../../shared', () => ({ revalidateApplicationDetail: vi.fn(), revalidateApplicationList: vi.fn() }))
vi.mock('../../catalog-client', () => ({ orchestratorAppCatalogClient: { getApplication: vi.fn() } }))
vi.mock('../../network-policy-client', () => ({ orchestratorAppNetworkPolicyClient: { setEgressRoute: vi.fn() } }))
vi.mock('../../safety', () => ({ sanitizeAndroidApplicationForUser: (app: unknown) => app }))

const appId = '3efe13c4-d805-42f9-a583-c6c6f6815b62'
const sweden = { gatewayId: 'gw-se', gatewayName: 'Sweden VPN', state: 'connected' } as const

const device = (egressRoute: AndroidApplication['egressRoute']) =>
  ({ id: appId, name: 'Banking', ownerUserId: 'owner-1', egressRoute }) as AndroidApplication

const egressFeature = (effective: boolean): FeatureFlagManifest => ({
  revision: 1,
  features: [
    {
      key: 'feature.egress-gateways',
      owner: 'network-policy',
      description: '',
      revision: 1,
      control: 'runtime',
      mutable: true,
      enabled: effective,
      supported: true,
      support: { status: 'available', message: '' },
      effective,
      syncStatus: 'applied',
      syncErrorCode: null,
      disablePolicy: 'block_new',
      lifecycle: 'permanent',
      removalCondition: null,
      dependencies: [],
      conflicts: []
    }
  ]
})

const signIn = (permissions: PermissionMap) =>
  vi.mocked(getCurrentUserContext).mockResolvedValue({
    ownerUserId: 'owner-1',
    isPlatformAdmin: false,
    permissions,
    quotas: { maxOpenApps: null, maxSessionSeconds: null, maxMemoryMb: null, maxCpuCpus: null }
  })

const routing = { 'applications:configure-egress': true, 'applications:use-egress-gateways': true } as const

beforeEach(() => {
  vi.resetAllMocks()
  signIn(routing)
  vi.mocked(loadFeatureFlags).mockResolvedValue(egressFeature(true))
  vi.mocked(orchestratorAppCatalogClient.getApplication)
    .mockResolvedValueOnce(device(null))
    .mockResolvedValueOnce(device(sweden))
  vi.mocked(orchestratorAppNetworkPolicyClient.setEgressRoute).mockResolvedValue({
    egressRoute: sweden,
    networkPolicy: null
  })
})

describe('setting a device internet route', () => {
  it('routes the device through a gateway, audits the change and returns the device', async () => {
    await expect(setEgressRouteAction(appId, 'gw-se')).resolves.toMatchObject({
      ok: true,
      data: { id: appId, egressRoute: sweden }
    })
    expect(orchestratorAppNetworkPolicyClient.setEgressRoute).toHaveBeenCalledWith(appId, 'gw-se')
    expect(recordAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        actorUserId: 'owner-1',
        category: 'application',
        action: 'application.network.route',
        resourceType: 'device',
        resourceId: appId,
        resourceLabel: 'Banking',
        details: { gatewayId: 'gw-se', gatewayName: 'Sweden VPN', previousGatewayId: null }
      })
    )
  })

  it('needs both network access and egress gateway permissions', async () => {
    signIn({ 'applications:configure-egress': true })

    await expect(setEgressRouteAction(appId, 'gw-se')).resolves.toMatchObject({
      ok: false,
      error: { code: 'forbidden' }
    })
    expect(orchestratorAppNetworkPolicyClient.setEgressRoute).not.toHaveBeenCalled()
    expect(recordAuditEvent).not.toHaveBeenCalled()
  })

  it('refuses a new gateway while the feature is off but still sends a device Direct', async () => {
    vi.mocked(loadFeatureFlags).mockResolvedValue(egressFeature(false))

    await expect(setEgressRouteAction(appId, 'gw-se')).resolves.toMatchObject({
      ok: false,
      error: { code: 'conflict', message: 'The Egress gateways feature is off.' }
    })
    expect(orchestratorAppNetworkPolicyClient.setEgressRoute).not.toHaveBeenCalled()

    vi.mocked(orchestratorAppCatalogClient.getApplication).mockReset().mockResolvedValue(device(null))
    vi.mocked(orchestratorAppNetworkPolicyClient.setEgressRoute).mockResolvedValue({
      egressRoute: null,
      networkPolicy: null
    })
    await expect(setEgressRouteAction(appId, null)).resolves.toMatchObject({ ok: true })
    expect(orchestratorAppNetworkPolicyClient.setEgressRoute).toHaveBeenCalledWith(appId, null)
  })

  it('explains a gateway that no longer exists', async () => {
    vi.mocked(orchestratorAppNetworkPolicyClient.setEgressRoute).mockRejectedValue(
      new OrchestratorRequestError('Unknown egress gateway.', 400, 'request', {
        code: 'validation',
        fields: ['gatewayId']
      })
    )

    await expect(setEgressRouteAction(appId, 'gw-gone')).resolves.toMatchObject({
      ok: false,
      error: { code: 'validation', message: 'This egress gateway no longer exists. Choose another one.' }
    })
    expect(recordAuditEvent).not.toHaveBeenCalled()
  })

  it('does not blame the gateway for other validation failures', async () => {
    vi.mocked(orchestratorAppNetworkPolicyClient.setEgressRoute).mockRejectedValue(
      new OrchestratorRequestError('Invalid request.', 400, 'request', { code: 'validation', fields: ['id'] })
    )

    const result = await setEgressRouteAction(appId, 'gw-se')
    expect(result).toMatchObject({ ok: false })
    expect(result).not.toMatchObject({
      error: { message: 'This egress gateway no longer exists. Choose another one.' }
    })
  })

  it('passes on why the orchestrator refused the change', async () => {
    vi.mocked(orchestratorAppNetworkPolicyClient.setEgressRoute).mockRejectedValue(
      new OrchestratorRequestError('The device is starting. Try again when it is running.', 409, 'request', {
        code: 'conflict'
      })
    )

    await expect(setEgressRouteAction(appId, 'gw-se')).resolves.toMatchObject({
      ok: false,
      error: { code: 'conflict', message: 'The device is starting. Try again when it is running.' }
    })
  })

  it('rejects a malformed gateway id before calling the orchestrator', async () => {
    await expect(setEgressRouteAction(appId, '../gw')).resolves.toMatchObject({
      ok: false,
      error: { code: 'validation' }
    })
    expect(orchestratorAppCatalogClient.getApplication).not.toHaveBeenCalled()
  })
})
