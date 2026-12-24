import { beforeEach, describe, expect, it, vi } from 'vitest'
import { inventoryLabels } from '@/shared/model/applications/inventory-labels'
import { fullPermissions } from '@/shared/permissions/permissions'
import { getCurrentUserContext } from '../../../current-user'
import { loadFeatureFlags, requireFeature } from '../../../features'
import { OrchestratorRequestError } from '../../../request'
import { orchestratorAppCatalogClient } from '../../catalog-client'
import { orchestratorAppNetworkPolicyClient } from '../../network-policy-client'
import { enforceResourceQuotas } from '../../safety'
import { submitCreateApplicationAction, updateApplicationAction } from './create-update-actions'
import {
  applyNetworkPoliciesAction,
  applyNetworkPolicyAction,
  reconcileNetworkPoliciesAction,
  updateNetworkPolicyAction
} from './network-policy-actions'
import type { FeatureFlagManifest } from '@/shared/contracts/feature-flags'
import type { PermissionMap, ResourceQuota } from '@/shared/permissions/permissions'

vi.mock('@/server/audit/events', () => ({ recordAuditEvent: vi.fn() }))
vi.mock('../../../current-user', () => ({
  getCurrentUserContext: vi.fn()
}))
vi.mock('../../../features', () => ({ loadFeatureFlags: vi.fn().mockResolvedValue(null), requireFeature: vi.fn() }))
vi.mock('../../../shared', () => ({ revalidateApplicationDetail: vi.fn(), revalidateApplicationList: vi.fn() }))
vi.mock('../../catalog-client', () => ({
  orchestratorAppCatalogClient: {
    getApplication: vi.fn(),
    createApplication: vi.fn(),
    listApplications: vi.fn(),
    updateApplication: vi.fn()
  }
}))
vi.mock('../../lifecycle-client', () => ({ orchestratorAppLifecycleClient: {} }))
vi.mock('../../network-policy-client', () => ({
  orchestratorAppNetworkPolicyClient: {
    updateNetworkPolicy: vi.fn(),
    applyNetworkPolicy: vi.fn(),
    reconcileNetworkPolicies: vi.fn()
  }
}))
vi.mock('../../safety', () => ({
  applyCreateResourceQuotas: (input: unknown) => input,
  sanitizeAndroidApplicationForUser: (app: unknown) => app,
  enforceResourceQuotas: vi.fn(),
  enforceSessionQuota: vi.fn()
}))

const user = (
  permissions: PermissionMap = {},
  isPlatformAdmin = false,
  quotas: ResourceQuota = { maxOpenApps: null, maxSessionSeconds: null, maxMemoryMb: null, maxCpuCpus: null }
) => ({
  ownerUserId: 'owner-1',
  isPlatformAdmin,
  permissions: isPlatformAdmin ? { ...fullPermissions, ...permissions } : permissions,
  quotas
})

const networkPolicyAppId = '3efe13c4-d805-42f9-a583-c6c6f6815b62'

const disabledFirewall: FeatureFlagManifest = {
  revision: 1,
  features: [
    {
      key: 'feature.firewall',
      owner: 'network-policy',
      description: 'Firewall enforcement.',
      revision: 1,
      control: 'runtime',
      mutable: true,
      enabled: false,
      supported: true,
      support: { status: 'available', message: '' },
      effective: false,
      syncStatus: 'applied',
      syncErrorCode: null,
      disablePolicy: 'block_new',
      lifecycle: 'permanent',
      removalCondition: null,
      dependencies: [],
      conflicts: []
    }
  ]
}

describe('network policy actions', () => {
  beforeEach(() => {
    vi.mocked(getCurrentUserContext).mockResolvedValue(
      user({
        'applications:configure-egress': true,
        'applications:use-internet': true
      })
    )
    vi.mocked(orchestratorAppCatalogClient.getApplication).mockResolvedValue({
      id: networkPolicyAppId,
      name: 'Test app',
      ownerUserId: 'owner-1'
    } as Awaited<ReturnType<typeof orchestratorAppCatalogClient.getApplication>>)
    vi.mocked(orchestratorAppNetworkPolicyClient.updateNetworkPolicy).mockResolvedValue({
      id: networkPolicyAppId,
      name: 'Test app'
    } as Awaited<ReturnType<typeof orchestratorAppNetworkPolicyClient.updateNetworkPolicy>>)
    vi.mocked(orchestratorAppNetworkPolicyClient.applyNetworkPolicy).mockResolvedValue({
      id: networkPolicyAppId,
      name: 'Test app'
    } as Awaited<ReturnType<typeof orchestratorAppNetworkPolicyClient.applyNetworkPolicy>>)
    vi.mocked(requireFeature).mockRejectedValue(new Error('feature.firewall is disabled.'))
  })

  it('resolves resource resets using the enforced quotas', async () => {
    const quotas = { maxOpenApps: null, maxSessionSeconds: null, maxMemoryMb: 512, maxCpuCpus: null }
    vi.mocked(getCurrentUserContext).mockResolvedValue(user({ 'applications:change-resources': true }, false, quotas))
    vi.mocked(orchestratorAppCatalogClient.updateApplication).mockResolvedValue({
      id: networkPolicyAppId,
      name: 'Test app'
    } as Awaited<ReturnType<typeof orchestratorAppCatalogClient.updateApplication>>)

    const result = await updateApplicationAction(networkPolicyAppId, { memoryLimitMb: null, cpuLimitCpus: null })

    expect(result.ok).toBe(true)
    expect(orchestratorAppCatalogClient.updateApplication).toHaveBeenCalledWith(
      networkPolicyAppId,
      { memoryLimitMb: 512, cpuLimitCpus: null },
      expect.objectContaining({ ownerUserId: 'owner-1' })
    )
  })

  it('requires the base image permission before changing the image', async () => {
    vi.mocked(getCurrentUserContext).mockResolvedValue(user({ 'applications:change-resources': true }))

    await expect(
      updateApplicationAction(networkPolicyAppId, { containerImage: 'redroid/redroid:16.0.0-latest' })
    ).resolves.toMatchObject({ ok: false, error: { code: 'forbidden' } })
    expect(orchestratorAppCatalogClient.updateApplication).not.toHaveBeenCalled()
  })

  it('sends the image access of the user who changes the image', async () => {
    vi.mocked(getCurrentUserContext).mockResolvedValue(
      user({ 'applications:change-base-image': true, 'applications:use-redroid-images': true })
    )
    vi.mocked(orchestratorAppCatalogClient.updateApplication).mockResolvedValue({
      id: networkPolicyAppId,
      name: 'Test app'
    } as Awaited<ReturnType<typeof orchestratorAppCatalogClient.updateApplication>>)

    const input = { containerImage: 'redroid/redroid:16.0.0-latest' }
    expect(await updateApplicationAction(networkPolicyAppId, input)).toMatchObject({ ok: true })
    const [, sent, actor] = vi.mocked(orchestratorAppCatalogClient.updateApplication).mock.calls[0] ?? []
    expect(sent).toEqual(input)
    expect(actor?.permissions).toMatchObject({ 'applications:use-redroid-images': true })
  })

  it('returns safe field messages for rejected runtime settings', async () => {
    vi.mocked(getCurrentUserContext).mockResolvedValue(
      user({ 'applications:change-resources': true, 'applications:change-session-limit': true })
    )
    vi.mocked(orchestratorAppCatalogClient.updateApplication).mockRejectedValueOnce(
      new OrchestratorRequestError('Internal validation details', 400, 'request', {
        fields: ['cpuLimitCpus', 'inactivityTimeoutSeconds']
      })
    )

    await expect(
      updateApplicationAction(networkPolicyAppId, {
        cpuLimitCpus: 129,
        inactivityTimeoutSeconds: 86401
      })
    ).resolves.toMatchObject({
      ok: false,
      error: {
        code: 'validation',
        fieldErrors: {
          cpuLimitCpus: ['Enter a CPU limit from 0.1 to 128 cores.'],
          inactivityTimeoutSeconds: ['Enter a timeout from 0 to 1,440 minutes.']
        }
      }
    })
  })

  it('allows disabling and applying a policy without a web feature gate', async () => {
    const input = { networkPolicyEnabled: false, networkPolicyAllowCidrs: [] }
    expect(await updateNetworkPolicyAction(networkPolicyAppId, input)).toMatchObject({ ok: true })
    expect(await applyNetworkPolicyAction(networkPolicyAppId)).toMatchObject({ ok: true })
    expect(orchestratorAppNetworkPolicyClient.updateNetworkPolicy).toHaveBeenCalledWith(networkPolicyAppId, input, true)
    expect(orchestratorAppNetworkPolicyClient.applyNetworkPolicy).toHaveBeenCalledWith(networkPolicyAppId)
    expect(requireFeature).not.toHaveBeenCalled()
  })

  it('names the destination list when one of its ranges is not IPv4', async () => {
    const result = await updateNetworkPolicyAction(networkPolicyAppId, {
      networkPolicyAllowCidrs: ['10.20.0.0/16', '10.20.0.0/40']
    })
    expect(result).toMatchObject({
      ok: false,
      error: { code: 'validation', status: 400, message: 'Invalid network policy settings.' }
    })
    expect(!result.ok && result.error.fieldErrors).toEqual({
      networkPolicyAllowCidrs: ['Use valid IPv4 ranges such as 10.20.0.0/16.']
    })
    expect(orchestratorAppNetworkPolicyClient.updateNetworkPolicy).not.toHaveBeenCalled()
  })

  it('applies the policy of each selected device and reports each one', async () => {
    const deniedId = '715145a8-936a-4db3-a825-f50efedceddf'
    vi.mocked(orchestratorAppCatalogClient.getApplication).mockImplementation(id =>
      Promise.resolve({ id, ownerUserId: id === deniedId ? 'owner-2' : 'owner-1' } as never)
    )
    expect(await applyNetworkPoliciesAction([deniedId, networkPolicyAppId])).toMatchObject({
      ok: true,
      data: [{ ok: false }, { ok: true, data: { id: networkPolicyAppId } }]
    })
    expect(orchestratorAppNetworkPolicyClient.applyNetworkPolicy).toHaveBeenCalledExactlyOnceWith(networkPolicyAppId)
  })

  it('sends the group egress decision and reports a denied update', async () => {
    vi.mocked(getCurrentUserContext).mockResolvedValue(user({ 'applications:configure-egress': true }))
    vi.mocked(orchestratorAppNetworkPolicyClient.updateNetworkPolicy).mockRejectedValueOnce(
      new OrchestratorRequestError('Denied', 403, 'request', { code: 'network_egress_forbidden' })
    )
    const input = { networkPolicyEnabled: false }
    await expect(updateNetworkPolicyAction(networkPolicyAppId, input)).resolves.toMatchObject({
      ok: false,
      error: { code: 'forbidden', message: 'You do not have permission to allow broad internet access.' }
    })
    expect(orchestratorAppNetworkPolicyClient.updateNetworkPolicy).toHaveBeenCalledWith(
      networkPolicyAppId,
      input,
      false
    )
  })

  it.each([updateNetworkPolicyAction, applyNetworkPolicyAction])(
    'preserves configuration permissions',
    async action => {
      vi.mocked(getCurrentUserContext).mockResolvedValue(user({ 'applications:use-internet': true }))
      await expect(action(networkPolicyAppId, { networkPolicyEnabled: false })).resolves.toMatchObject({
        ok: false,
        error: { code: 'forbidden' }
      })
      expect(orchestratorAppNetworkPolicyClient.updateNetworkPolicy).not.toHaveBeenCalled()
      expect(orchestratorAppNetworkPolicyClient.applyNetworkPolicy).not.toHaveBeenCalled()
    }
  )

  it.each([updateNetworkPolicyAction, applyNetworkPolicyAction])('preserves ownership checks', async action => {
    vi.mocked(getCurrentUserContext).mockResolvedValue({
      ...user({ 'applications:configure-egress': true }),
      ownerUserId: 'other-owner'
    })
    await expect(action(networkPolicyAppId, { networkPolicyEnabled: false })).resolves.toMatchObject({
      ok: false,
      error: { code: 'not_found' }
    })
    expect(orchestratorAppNetworkPolicyClient.updateNetworkPolicy).not.toHaveBeenCalled()
    expect(orchestratorAppNetworkPolicyClient.applyNetworkPolicy).not.toHaveBeenCalled()
  })

  it('passes enforcement errors through instead of throwing a page-not-found error', async () => {
    vi.mocked(orchestratorAppNetworkPolicyClient.updateNetworkPolicy).mockRejectedValue(
      new OrchestratorRequestError('feature.firewall is disabled.', 409)
    )
    await expect(updateNetworkPolicyAction(networkPolicyAppId, { networkPolicyEnabled: true })).resolves.toMatchObject({
      ok: false,
      error: {
        code: 'conflict',
        message: 'Could not save network policy. Restricted access requires the Firewall feature to be enabled.'
      }
    })
    expect(requireFeature).not.toHaveBeenCalled()
  })

  it('keeps bulk reconciliation gated', async () => {
    vi.mocked(getCurrentUserContext).mockResolvedValue(user({}, true))
    await expect(reconcileNetworkPoliciesAction()).rejects.toThrow('feature.firewall is disabled.')
    expect(orchestratorAppNetworkPolicyClient.reconcileNetworkPolicies).not.toHaveBeenCalled()
  })

  it('rejects signed-out and non-admin callers before loading firewall state', async () => {
    vi.mocked(getCurrentUserContext).mockRejectedValueOnce(new Error('Sign in'))
    await expect(reconcileNetworkPoliciesAction()).rejects.toThrow('Sign in')
    await expect(reconcileNetworkPoliciesAction()).rejects.toMatchObject({ status: 403 })
    expect(requireFeature).not.toHaveBeenCalled()
    expect(orchestratorAppNetworkPolicyClient.reconcileNetworkPolicies).not.toHaveBeenCalled()
  })

  it('uses unrestricted access for a draft with no network fields when Firewall is disabled', async () => {
    const actor = user({ 'applications:create': true, 'applications:use-internet': true })
    const id = '6d8b5e09-e4bf-4568-9aa9-0572237c04d3'
    vi.mocked(getCurrentUserContext).mockResolvedValue(actor)
    vi.mocked(loadFeatureFlags).mockResolvedValueOnce(disabledFirewall)
    vi.mocked(orchestratorAppCatalogClient.createApplication).mockResolvedValue({
      id,
      name: 'Test app'
    } as Awaited<ReturnType<typeof orchestratorAppCatalogClient.createApplication>>)

    const result = await submitCreateApplicationAction({ name: 'Test app' })

    expect(result).toMatchObject({ ok: true, data: { id } })
    expect(orchestratorAppCatalogClient.createApplication).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Test app', networkPolicyEnabled: false }),
      result.requestId,
      null,
      actor
    )
  })

  it('denies creation without unrestricted internet permission when Firewall is disabled', async () => {
    vi.mocked(getCurrentUserContext).mockResolvedValue(user({ 'applications:create': true }))
    vi.mocked(loadFeatureFlags).mockResolvedValueOnce(disabledFirewall)

    await expect(submitCreateApplicationAction({ name: 'Test app' })).resolves.toMatchObject({
      ok: false,
      error: { code: 'forbidden' }
    })
    expect(orchestratorAppCatalogClient.createApplication).not.toHaveBeenCalled()
  })

  it('leaves manual open-app admission to the orchestrator with the configured limit', async () => {
    const actor = user({ 'applications:create': true }, false, {
      maxOpenApps: 2,
      maxCpuCpus: 1,
      maxMemoryMb: 512,
      maxSessionSeconds: 60
    })
    vi.mocked(getCurrentUserContext).mockResolvedValue(actor)
    vi.mocked(orchestratorAppCatalogClient.createApplication).mockResolvedValueOnce({
      id: '6d8b5e09-e4bf-4568-9aa9-0572237c04d3',
      name: 'Test app'
    } as Awaited<ReturnType<typeof orchestratorAppCatalogClient.createApplication>>)

    const result = await submitCreateApplicationAction({ name: 'Test app' })

    expect(result).toMatchObject({ ok: true })
    expect(orchestratorAppCatalogClient.listApplications).not.toHaveBeenCalled()
    expect(orchestratorAppCatalogClient.createApplication).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Test app' }),
      result.requestId,
      2,
      actor
    )
  })

  it('skips web quota checks while preserving the configured limit for transactional admission', async () => {
    const actor = user({}, true, { maxOpenApps: 0, maxCpuCpus: 1, maxMemoryMb: 512, maxSessionSeconds: 60 })
    vi.mocked(getCurrentUserContext).mockResolvedValue(actor)
    vi.mocked(loadFeatureFlags).mockResolvedValueOnce({
      revision: 1,
      features: [
        {
          key: 'feature.resource-quota',
          owner: 'android-apps',
          description: 'Per-user resource quotas.',
          revision: 1,
          control: 'runtime',
          mutable: true,
          enabled: false,
          supported: true,
          support: { status: 'available', message: '' },
          effective: false,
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
    const id = '6d8b5e09-e4bf-4568-9aa9-0572237c04d3'
    vi.mocked(orchestratorAppCatalogClient.createApplication).mockResolvedValue({
      id,
      name: 'Test app'
    } as Awaited<ReturnType<typeof orchestratorAppCatalogClient.createApplication>>)
    const result = await submitCreateApplicationAction({ name: 'Test app' })
    expect(result).toMatchObject({ ok: true, data: { id } })
    expect(enforceResourceQuotas).toHaveBeenCalledWith(
      { name: 'Test app' },
      { maxOpenApps: null, maxCpuCpus: null, maxMemoryMb: null, maxSessionSeconds: null }
    )
    expect(orchestratorAppCatalogClient.createApplication).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Test app' }),
      result.requestId,
      0,
      actor
    )
  })

  it('treats an acknowledgement with no app ID as unconfirmed', async () => {
    vi.mocked(getCurrentUserContext).mockResolvedValue(user({}, true))
    vi.mocked(orchestratorAppCatalogClient.createApplication).mockResolvedValue({
      name: 'Test app'
    } as Awaited<ReturnType<typeof orchestratorAppCatalogClient.createApplication>>)
    const result = await submitCreateApplicationAction({ name: 'Test app' })
    expect(result).toMatchObject({
      ok: false,
      error: { code: 'upstream_error', requestId: result.requestId }
    })
    expect(!result.ok && result.error.message).toContain(`Check ${inventoryLabels.managed} before trying again`)
  })

  it.each([true, undefined])('keeps restricted creation gated (%s)', async networkPolicyEnabled => {
    vi.mocked(getCurrentUserContext).mockResolvedValue(user({}, true))
    vi.mocked(orchestratorAppCatalogClient.createApplication).mockRejectedValue(
      new OrchestratorRequestError('feature.firewall is disabled.', 409, 'request-1', { code: 'feature_disabled' })
    )
    const result = await submitCreateApplicationAction({ name: 'Test app', networkPolicyEnabled })
    expect(result).toMatchObject({
      ok: false,
      error: { code: 'conflict' }
    })
    expect(!result.ok && result.error.message).toContain('Restricted network access requires Firewall')
  })

  it('returns a safe outage message with the same request reference sent upstream', async () => {
    vi.mocked(getCurrentUserContext).mockResolvedValue(user({}, true))
    vi.mocked(orchestratorAppCatalogClient.createApplication).mockRejectedValue(
      new OrchestratorRequestError('connect ENOENT /private/container-engine.sock', 503, 'request-1', {
        code: 'container_engine_unavailable'
      })
    )
    const result = await submitCreateApplicationAction({ name: 'Test app', networkPolicyEnabled: false })
    expect(result).toMatchObject({
      ok: false,
      error: { code: 'upstream_unavailable' }
    })
    expect(!result.ok && result.error.message).toContain('Docker or Podman connection')
    expect(JSON.stringify(result)).not.toContain('/private/')
    expect(orchestratorAppCatalogClient.createApplication).toHaveBeenCalledWith(
      expect.anything(),
      result.requestId,
      null,
      expect.objectContaining({ isPlatformAdmin: true })
    )
  })

  it('maps validation field names without forwarding upstream details', async () => {
    vi.mocked(getCurrentUserContext).mockResolvedValue(user({}, true))
    vi.mocked(orchestratorAppCatalogClient.createApplication).mockRejectedValue(
      new OrchestratorRequestError('private backend details', 400, 'request-1', {
        fields: ['memoryLimitMb', 'ownerUserId']
      })
    )
    await expect(submitCreateApplicationAction({ name: 'Test app' })).resolves.toMatchObject({
      ok: false,
      error: {
        code: 'validation',
        fieldErrors: { memoryLimitMb: ['Enter a whole number from 128 to 262,144 MB.'] }
      }
    })
  })
})
