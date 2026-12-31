import { beforeEach, describe, expect, it, vi } from 'vitest'
import { orchestratorAppCatalogClient } from '../applications/catalog-client'
import { orchestratorSettingsClient } from '../settings/client'
import { loadDeviceEgressPolicy } from './device-egress-policy'

vi.mock('@/server/auth/authorization', () => ({ requireAdmin: vi.fn() }))
vi.mock('../applications/catalog-client', () => ({ orchestratorAppCatalogClient: { getApplication: vi.fn() } }))
vi.mock('../settings/client', () => ({ orchestratorSettingsClient: { getFeatures: vi.fn() } }))

const features = (...effective: string[]) =>
  ({ features: effective.map(key => ({ key, effective: true })) }) as Awaited<
    ReturnType<typeof orchestratorSettingsClient.getFeatures>
  >

const policy = { enabled: true, allowCidrs: ['10.0.0.0/8'], result: null, appliedAt: null }

describe('device egress policy', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(orchestratorSettingsClient.getFeatures).mockResolvedValue(features('feature.firewall', 'feature.android'))
    vi.mocked(orchestratorAppCatalogClient.getApplication).mockResolvedValue({
      id: 'app-1',
      name: 'Shop',
      ownerUserId: 'user-1',
      status: { currentStatus: 'running' },
      network: { networkName: 'rebroid-net-1', policy }
    } as never)
  })

  it.each([
    ['the firewall', 'feature.android'],
    ['Android', 'feature.firewall']
  ])('shows no policy while %s is off', async (_name, on) => {
    vi.mocked(orchestratorSettingsClient.getFeatures).mockResolvedValue(features(on))

    await expect(loadDeviceEgressPolicy('app-1')).resolves.toBeNull()
    expect(orchestratorAppCatalogClient.getApplication).not.toHaveBeenCalled()
  })
})
