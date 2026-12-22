import { describe, expect, it } from 'vitest'
import {
  buildNetworksGridHref,
  canRemoveSelectedNetworks,
  networkHasAttachedContainers
} from './runtime-networks-section-model'
import type { PlatformNetwork } from '@/shared/contracts/platform'

const network = (overrides: Partial<PlatformNetwork> = {}): PlatformNetwork =>
  ({
    id: 'net-1',
    name: 'rebroid-net',
    shortId: 'abc123',
    driver: 'bridge',
    scope: 'local',
    managed: true,
    internal: false,
    subnets: [],
    gateways: [],
    containers: [],
    ...overrides
  }) as PlatformNetwork

describe('orchestrator networks section model', () => {
  it('omits default managed ownership and empty query values', () => {
    expect(
      buildNetworksGridHref({
        gridQuery: { ownership: 'managed' },
        patch: { q: undefined }
      })
    ).toBe('/admin/docker/networks')
  })

  it('detects attached containers before danger network removal', () => {
    expect(networkHasAttachedContainers(network())).toBe(false)
    expect(networkHasAttachedContainers(network({ containers: ['container-1'] }))).toBe(true)
  })

  it('allows bulk removal only when every selected network is detached', () => {
    expect(canRemoveSelectedNetworks([])).toBe(false)
    expect(canRemoveSelectedNetworks([network(), network({ id: 'net-2' })])).toBe(true)
    expect(canRemoveSelectedNetworks([network(), network({ id: 'net-2', containers: ['container-1'] })])).toBe(false)
  })
})
