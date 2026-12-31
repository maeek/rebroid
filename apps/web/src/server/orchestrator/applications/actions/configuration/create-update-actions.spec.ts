import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fullPermissions } from '@/shared/permissions/permissions'
import { previewFeature } from '@/shared/testing/preview-features'
import { accountContext } from '@/test/orchestrator-fixtures'
import { getCurrentUserContext } from '../../../current-user'
import { loadFeatureFlags } from '../../../features'
import { orchestratorAppCatalogClient } from '../../catalog-client'
import { getEnforcedResourceQuota } from '../../resource-quota'
import { submitCreateApplicationAction, updateApplicationAction } from './create-update-actions'
import type { CreateApplicationActionInput, UpdateAndroidApplicationInput } from '@/shared/contracts/application'
import type { FeatureFlagManifest, FeatureFlagState } from '@/shared/contracts/feature-flags'
import type { PermissionId } from '@/shared/permissions/permissions'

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
  vi.mocked(getCurrentUserContext).mockResolvedValue(
    accountContext({ ownerUserId: 'owner', isPlatformAdmin: true }) as Awaited<ReturnType<typeof getCurrentUserContext>>
  )
})

describe('permissions for app settings', () => {
  const without = (...missing: PermissionId[]) =>
    vi.mocked(getCurrentUserContext).mockResolvedValue(
      accountContext({
        ownerUserId: 'owner',
        permissions: { ...fullPermissions, ...Object.fromEntries(missing.map(permission => [permission, false])) }
      }) as Awaited<ReturnType<typeof getCurrentUserContext>>
    )

  const refusal = (message: string) => ({ ok: false, error: { code: 'forbidden', status: 403, message } })
  const resources = refusal('You do not have permission to change resource limits.')
  const sessionLimit = refusal('You do not have permission to change session limits.')
  const containerArgs = refusal('You do not have permission to change container arguments.')
  const baseImage = refusal('You do not have permission to change the base image.')
  const networkAccess = refusal('You do not have permission to configure network access.')

  it.each<[string, PermissionId, UpdateAndroidApplicationInput, object]>([
    ['a memory limit', 'applications:change-resources', { memoryLimitMb: 2048 }, resources],
    ['a CPU limit', 'applications:change-resources', { cpuLimitCpus: 2 }, resources],
    ['a session limit', 'applications:change-session-limit', { inactivityTimeoutSeconds: 600 }, sessionLimit],
    ['container arguments', 'applications:change-container-args', { containerArgs: 'sleep infinity' }, containerArgs],
    ['a base image', 'applications:change-base-image', { containerImage: 'redroid/redroid:14.0.0-latest' }, baseImage]
  ])('needs a permission to create or update an app with %s', async (_, permission, input, refused) => {
    without(permission)
    await expect(
      submitCreateApplicationAction({ name: 'Signal', ...input } as CreateApplicationActionInput)
    ).resolves.toMatchObject(refused)
    await expect(updateApplicationAction(appId, input)).resolves.toMatchObject(refused)
    expect(orchestratorAppCatalogClient.createApplication).not.toHaveBeenCalled()
    expect(orchestratorAppCatalogClient.getApplication).not.toHaveBeenCalled()
    expect(orchestratorAppCatalogClient.updateApplication).not.toHaveBeenCalled()
  })

  it.each<[string, PermissionId, UpdateAndroidApplicationInput, object]>([
    ['memory limit', 'applications:change-resources', { memoryLimitMb: null }, resources],
    ['CPU limit', 'applications:change-resources', { cpuLimitCpus: null }, resources],
    ['container arguments', 'applications:change-container-args', { containerArgs: null }, containerArgs]
  ])('needs the same permission to clear the %s', async (_, permission, input, refused) => {
    without(permission)
    await expect(updateApplicationAction(appId, input)).resolves.toMatchObject(refused)
    expect(orchestratorAppCatalogClient.updateApplication).not.toHaveBeenCalled()
  })

  it.each<[string, Partial<CreateApplicationActionInput>]>([
    ['the firewall', { networkPolicyEnabled: true }],
    ['internet access', { networkPolicyAllowInternet: false }],
    ['allowed ranges', { networkPolicyAllowCidrs: [] }]
  ])('needs a permission to create an app with a choice for %s', async (_, input) => {
    without('applications:configure-egress')
    await expect(submitCreateApplicationAction({ name: 'Signal', ...input })).resolves.toMatchObject(networkAccess)
    expect(orchestratorAppCatalogClient.createApplication).not.toHaveBeenCalled()
  })

  it('needs internet access to create an app without a network choice while the firewall is off', async () => {
    without('applications:use-internet')
    vi.mocked(loadFeatureFlags).mockResolvedValueOnce({
      revision: 1,
      features: [effectiveFeature('feature.firewall', false)]
    })
    await expect(submitCreateApplicationAction({ name: 'Signal' })).resolves.toMatchObject(
      refusal('Creating an app while Firewall is unavailable requires unrestricted internet access permission.')
    )
    expect(orchestratorAppCatalogClient.createApplication).not.toHaveBeenCalled()
  })

  it('names the base image first when creating and last when updating', async () => {
    without('applications:change-base-image', 'applications:change-resources')
    const input = { containerImage: 'redroid/redroid:14.0.0-latest', memoryLimitMb: 2048 }
    await expect(submitCreateApplicationAction({ name: 'Signal', ...input })).resolves.toMatchObject(baseImage)
    await expect(updateApplicationAction(appId, input)).resolves.toMatchObject(resources)
  })
})

describe('internet-only network access on creation', () => {
  it('needs permission to use the internet', async () => {
    vi.mocked(getCurrentUserContext).mockResolvedValue(
      accountContext({
        ownerUserId: 'owner',
        permissions: { ...fullPermissions, 'applications:use-internet': false }
      }) as Awaited<ReturnType<typeof getCurrentUserContext>>
    )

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
  ...previewFeature(key, 'network-policy'),
  enabled: effective,
  effective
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
    vi.mocked(getCurrentUserContext).mockResolvedValue(
      accountContext({
        ownerUserId: 'owner',
        permissions: { ...fullPermissions, 'applications:use-egress-gateways': false }
      }) as Awaited<ReturnType<typeof getCurrentUserContext>>
    )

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
