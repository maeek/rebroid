import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fullPermissions } from '@/shared/permissions/permissions'
import { getCurrentUserContext } from '../../../current-user'
import { loadFeatureFlags } from '../../../features'
import { orchestratorAppCatalogClient } from '../../catalog-client'
import { orchestratorAppLifecycleClient } from '../../lifecycle-client'
import { getEnforcedResourceQuota } from '../../resource-quota'
import { submitCreateApplicationAction, updateApkAction, updateApplicationAction } from './create-update-actions'
import type { CreateApplicationActionInput, UpdateAndroidApplicationInput } from '@/shared/contracts/application'
import type { FeatureFlagManifest, FeatureFlagState } from '@/shared/contracts/feature-flags'

vi.mock('@/server/observability/request-id', () => ({ getRequestId: () => 'request-id' }))
vi.mock('@/server/audit/application-event', () => ({ recordApplicationAudit: vi.fn() }))
vi.mock('../../../current-user', () => ({ getCurrentUserContext: vi.fn() }))
vi.mock('../../../features', () => ({ loadFeatureFlags: vi.fn().mockResolvedValue(null) }))
vi.mock('../../../shared', () => ({ revalidateApplicationDetail: vi.fn(), revalidateApplicationList: vi.fn() }))
vi.mock('../../catalog-client', () => ({
  orchestratorAppCatalogClient: { getApplication: vi.fn(), createApplication: vi.fn(), updateApplication: vi.fn() }
}))
vi.mock('../../lifecycle-client', () => ({ orchestratorAppLifecycleClient: { updateApk: vi.fn() } }))
vi.mock('../../resource-quota', () => ({ getEnforcedResourceQuota: vi.fn().mockResolvedValue({}) }))

const appId = '3efe13c4-d805-42f9-a583-c6c6f6815b62'

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(getCurrentUserContext).mockResolvedValue({
    ownerUserId: 'owner',
    isPlatformAdmin: true,
    permissions: fullPermissions,
    quotas: { maxOpenApps: null, maxSessionSeconds: null, maxMemoryMb: null, maxCpuCpus: null }
  } as Awaited<ReturnType<typeof getCurrentUserContext>>)
})

describe('app settings input', () => {
  it.each([
    ['an owner chosen by the caller', { name: 'Signal', ownerUserId: 'someone-else' }, 'ownerUserId'],
    ['memory above the runtime limit', { name: 'Signal', memoryLimitMb: 10_000_000 }, 'memoryLimitMb'],
    ['a fractional timeout', { name: 'Signal', inactivityTimeoutSeconds: 1.5 }, 'inactivityTimeoutSeconds'],
    ['a one-character name', { name: 'S' }, 'name'],
    ['container arguments over 2,048 characters', { name: 'Signal', containerArgs: 'x'.repeat(2049) }, 'containerArgs']
  ])('rejects %s when creating, before authorizing or calling the orchestrator', async (_, input, field) => {
    const result = await submitCreateApplicationAction(input as CreateApplicationActionInput)
    expect(result).toMatchObject({
      ok: false,
      error: { code: 'validation', status: 400, fieldErrors: { [field]: [expect.any(String)] } }
    })
    expect(getCurrentUserContext).not.toHaveBeenCalled()
    expect(orchestratorAppCatalogClient.createApplication).not.toHaveBeenCalled()
  })

  it('uses the settings form messages for invalid fields', async () => {
    const result = await submitCreateApplicationAction({ name: 'Signal', cpuLimitCpus: 0 })
    expect(result).toMatchObject({
      ok: false,
      error: {
        message: 'Review the highlighted fields and try again.',
        fieldErrors: { cpuLimitCpus: ['Enter a CPU limit from 0.1 to 128 cores.'] }
      }
    })
  })

  it.each([
    [
      'a range that is not IPv4',
      { networkPolicyAllowCidrs: ['10.20.0.0/16', 'example.com'] },
      { networkPolicyAllowCidrs: ['Use valid IPv4 ranges such as 10.20.0.0/16.'] }
    ],
    [
      'an APK id that is not a UUID',
      { uploadedApkId: 'apk-1' },
      { uploadedApkId: ['Choose another saved APK, upload a new file, or clear the selection.'] }
    ]
  ])('puts %s on its form field, as the orchestrator does', async (_, input, fieldErrors) => {
    const result = await submitCreateApplicationAction({ name: 'Signal', ...input })
    expect(result).toMatchObject({ ok: false, error: { code: 'validation', status: 400 } })
    expect(!result.ok && result.error.fieldErrors).toEqual(fieldErrors)
    expect(orchestratorAppCatalogClient.createApplication).not.toHaveBeenCalled()
  })

  it('rejects an APK id that is not a UUID when changing the APK', async () => {
    await expect(updateApkAction(appId, 'apk-1')).resolves.toMatchObject({
      ok: false,
      error: { code: 'validation', fieldErrors: { uploadedApkId: [expect.any(String)] } }
    })
    expect(orchestratorAppCatalogClient.getApplication).not.toHaveBeenCalled()
    expect(orchestratorAppLifecycleClient.updateApk).not.toHaveBeenCalled()
  })

  it.each([
    ['an unbounded device ID', 'x'.repeat(300), { name: 'Signal' }],
    ['a field the update cannot change', appId, { ownerUserId: 'someone-else' }],
    ['a non-numeric CPU limit', appId, { cpuLimitCpus: '2' }]
  ])('rejects %s when updating, before reading the app', async (_, id, input) => {
    const result = await updateApplicationAction(id, input as UpdateAndroidApplicationInput)
    expect(result).toMatchObject({ ok: false, error: { code: 'validation' } })
    expect(getCurrentUserContext).not.toHaveBeenCalled()
    expect(orchestratorAppCatalogClient.getApplication).not.toHaveBeenCalled()
    expect(orchestratorAppCatalogClient.updateApplication).not.toHaveBeenCalled()
  })
})

describe('internet-only network access on creation', () => {
  it('needs permission to use the internet', async () => {
    vi.mocked(getCurrentUserContext).mockResolvedValue({
      ownerUserId: 'owner',
      isPlatformAdmin: false,
      permissions: { ...fullPermissions, 'applications:use-internet': false },
      quotas: { maxOpenApps: null, maxSessionSeconds: null, maxMemoryMb: null, maxCpuCpus: null }
    } as Awaited<ReturnType<typeof getCurrentUserContext>>)

    const result = await submitCreateApplicationAction({
      name: 'Signal',
      networkPolicyEnabled: true,
      networkPolicyAllowInternet: true
    })

    expect(result).toMatchObject({
      ok: false,
      error: { code: 'forbidden', message: 'You do not have permission to allow broad internet access.' }
    })
    expect(orchestratorAppCatalogClient.createApplication).not.toHaveBeenCalled()
  })
})

const effectiveFeature = (key: FeatureFlagState['key'], effective = true): FeatureFlagState => ({
  key,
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
})

const egressManifest = (effective: boolean): FeatureFlagManifest => ({
  revision: 1,
  features: [effectiveFeature('feature.firewall'), effectiveFeature('feature.egress-gateways', effective)]
})

describe('internet route on creation', () => {
  const createWithGateway = () =>
    submitCreateApplicationAction({ name: 'Signal', networkPolicyEnabled: true, egressGatewayId: 'gw-se' })

  it('sends the chosen gateway to the orchestrator', async () => {
    vi.mocked(loadFeatureFlags).mockResolvedValueOnce(egressManifest(true))
    vi.mocked(getEnforcedResourceQuota).mockResolvedValueOnce({
      maxOpenApps: null,
      maxSessionSeconds: null,
      maxMemoryMb: null,
      maxCpuCpus: null
    })
    vi.mocked(orchestratorAppCatalogClient.createApplication).mockResolvedValue({ id: appId } as never)

    await expect(createWithGateway()).resolves.toMatchObject({ ok: true, data: { id: appId } })
    expect(orchestratorAppCatalogClient.createApplication).toHaveBeenCalledWith(
      expect.objectContaining({ egressGatewayId: 'gw-se' }),
      expect.anything(),
      null,
      expect.anything()
    )
  })

  it('needs permission to use egress gateways', async () => {
    vi.mocked(loadFeatureFlags).mockResolvedValueOnce(egressManifest(true))
    vi.mocked(getCurrentUserContext).mockResolvedValue({
      ownerUserId: 'owner',
      isPlatformAdmin: false,
      permissions: { ...fullPermissions, 'applications:use-egress-gateways': false },
      quotas: { maxOpenApps: null, maxSessionSeconds: null, maxMemoryMb: null, maxCpuCpus: null }
    } as Awaited<ReturnType<typeof getCurrentUserContext>>)

    await expect(createWithGateway()).resolves.toMatchObject({
      ok: false,
      error: { code: 'forbidden', message: 'You do not have permission to use egress gateways.' }
    })
    expect(orchestratorAppCatalogClient.createApplication).not.toHaveBeenCalled()
  })

  it('refuses a gateway while the feature is off', async () => {
    vi.mocked(loadFeatureFlags).mockResolvedValueOnce(egressManifest(false))

    await expect(createWithGateway()).resolves.toMatchObject({
      ok: false,
      error: { code: 'conflict', message: 'The Egress gateways feature is off.' }
    })
    expect(orchestratorAppCatalogClient.createApplication).not.toHaveBeenCalled()
  })
})
