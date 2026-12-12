import { beforeEach, describe, expect, it, vi } from 'vitest'
import { requireAdmin } from '@/server/auth/authorization'
import { orchestratorAppCatalogClient } from '../applications/catalog-client'
import { orchestratorSettingsClient } from '../settings/client'
import { loadDeviceEgressPolicy } from './device-egress-policy'

vi.mock('@/server/auth/authorization', () => ({ requireAdmin: vi.fn() }))
vi.mock('../applications/catalog-client', () => ({ orchestratorAppCatalogClient: { getApplication: vi.fn() } }))
vi.mock('../settings/client', () => ({ orchestratorSettingsClient: { getFeatures: vi.fn() } }))

const features = (effective: boolean) =>
  ({ features: [{ key: 'feature.firewall', effective }] }) as Awaited<
    ReturnType<typeof orchestratorSettingsClient.getFeatures>
  >

const policy = { enabled: true, allowCidrs: ['10.0.0.0/8'], result: null, appliedAt: null }

describe('device egress policy', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(orchestratorSettingsClient.getFeatures).mockResolvedValue(features(true))
    vi.mocked(orchestratorAppCatalogClient.getApplication).mockResolvedValue({
      id: 'app-1',
      name: 'Shop',
      ownerUserId: 'user-1',
      status: { currentStatus: 'running' },
      network: { networkName: 'rebroid-net-1', policy }
    } as never)
  })

  it('reads only the policy fields of the device', async () => {
    await expect(loadDeviceEgressPolicy('app-1')).resolves.toEqual({
      id: 'app-1',
      name: 'Shop',
      ownerUserId: 'user-1',
      status: { currentStatus: 'running' },
      network: { policy }
    })
    expect(requireAdmin).toHaveBeenCalledOnce()
    expect(orchestratorAppCatalogClient.getApplication).toHaveBeenCalledWith('app-1')
  })

  it('skips a resource that belongs to no device', async () => {
    await expect(loadDeviceEgressPolicy(null)).resolves.toBeNull()
    expect(orchestratorSettingsClient.getFeatures).not.toHaveBeenCalled()
  })

  it('shows no policy while the firewall feature is off', async () => {
    vi.mocked(orchestratorSettingsClient.getFeatures).mockResolvedValue(features(false))

    await expect(loadDeviceEgressPolicy('app-1')).resolves.toBeNull()
    expect(orchestratorAppCatalogClient.getApplication).not.toHaveBeenCalled()
  })
})
