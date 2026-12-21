import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getCurrentUserContext } from '../current-user'
import { loadFeatureFlags } from '../features'
import { orchestratorEgressGatewaysClient } from './client'
import { listEgressGatewayOptionsAction } from './options-actions'
import type { EgressGateway } from '@/shared/contracts/egress-gateways'
import type { FeatureFlagManifest } from '@/shared/contracts/feature-flags'
import type { PermissionMap } from '@/shared/permissions/permissions'

vi.mock('@/server/observability/request-id', () => ({ getRequestId: vi.fn(() => Promise.resolve('request-1')) }))
vi.mock('next/navigation', () => ({ unstable_rethrow: vi.fn() }))
vi.mock('../current-user', () => ({ getCurrentUserContext: vi.fn() }))
vi.mock('../features', () => ({ loadFeatureFlags: vi.fn() }))
vi.mock('./client', () => ({ orchestratorEgressGatewaysClient: { list: vi.fn() } }))

const gateway = (id: string, name: string, state: EgressGateway['state']): EgressGateway => ({
  id,
  name,
  sourceType: 'container',
  containerName: `container-${id}`,
  containerId: 'c0ffee',
  composeService: null,
  composeNetworks: [],
  keepAttached: false,
  state,
  stateReason: null,
  problem: null,
  egressNetworkName: `rebroid-egress-${id}`,
  gatewayIp: null,
  lastExitIp: '185.65.134.1',
  lastExitCountry: 'SE',
  lastTestedAt: null,
  deviceCount: 3,
  createdAt: '2026-12-13T10:00:00.000Z',
  updatedAt: '2026-12-13T10:00:00.000Z'
})

const manifest = (effective: boolean): FeatureFlagManifest => ({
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

const signIn = (permissions: PermissionMap, isPlatformAdmin = false) =>
  vi.mocked(getCurrentUserContext).mockResolvedValue({
    ownerUserId: 'user-1',
    isPlatformAdmin,
    permissions,
    quotas: { maxOpenApps: null, maxSessionSeconds: null, maxMemoryMb: null, maxCpuCpus: null }
  })

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(loadFeatureFlags).mockResolvedValue(manifest(true))
  vi.mocked(orchestratorEgressGatewaysClient.list).mockResolvedValue({
    availability: { available: true, reason: null },
    gateways: [gateway('gw-se', 'Sweden VPN', 'connected'), gateway('gw-nl', 'Netherlands', 'tunnel-down')]
  })
})

describe('egress gateway options', () => {
  it('gives an account that may use gateways only their names and states', async () => {
    signIn({ 'applications:use-egress-gateways': true })

    await expect(listEgressGatewayOptionsAction()).resolves.toEqual({
      ok: true,
      requestId: 'request-1',
      data: [
        { id: 'gw-se', name: 'Sweden VPN', state: 'connected' },
        { id: 'gw-nl', name: 'Netherlands', state: 'tunnel-down' }
      ]
    })
  })

  it('lets a platform administrator read them without the permission', async () => {
    signIn({}, true)

    await expect(listEgressGatewayOptionsAction()).resolves.toMatchObject({ ok: true, data: [{ id: 'gw-se' }, {}] })
  })

  it('refuses an account without the permission', async () => {
    signIn({ 'applications:configure-egress': true })

    await expect(listEgressGatewayOptionsAction()).resolves.toMatchObject({ ok: false, error: { code: 'forbidden' } })
    expect(orchestratorEgressGatewaysClient.list).not.toHaveBeenCalled()
  })

  it('is empty while the Egress gateways feature is off', async () => {
    signIn({ 'applications:use-egress-gateways': true })
    vi.mocked(loadFeatureFlags).mockResolvedValue(manifest(false))

    await expect(listEgressGatewayOptionsAction()).resolves.toMatchObject({ ok: true, data: [] })
    expect(orchestratorEgressGatewaysClient.list).not.toHaveBeenCalled()
  })
})
