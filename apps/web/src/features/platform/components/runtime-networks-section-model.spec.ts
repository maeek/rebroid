import { describe, expect, it } from 'vitest'
import { summarizePlatformBulkRemoveResults } from './runtime-grid-query-utils'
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
  it('builds compact hrefs from existing grid query plus patch values', () => {
    expect(
      buildNetworksGridHref({
        gridQuery: { q: 'redroid', ownership: 'managed', sort: 'name:asc' },
        patch: { q: 'infra' }
      })
    ).toBe('/runtime/networks?q=infra&sort=name%3Aasc')
  })

  it('omits default managed ownership and empty query values', () => {
    expect(
      buildNetworksGridHref({
        gridQuery: { ownership: 'managed' },
        patch: { q: undefined }
      })
    ).toBe('/runtime/networks')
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

  it('summarizes bulk remove results for toast feedback', () => {
    expect(summarizePlatformBulkRemoveResults([{ status: 'fulfilled', value: undefined }], 'network')).toEqual({
      title: 'Selected networks removed'
    })
    expect(
      summarizePlatformBulkRemoveResults(
        [
          { status: 'rejected', reason: new Error('failed') },
          { status: 'rejected', reason: new Error('failed again') }
        ],
        'network'
      )
    ).toEqual({
      title: 'Some networks could not be removed',
      description: '0 succeeded, 2 failed. failed',
      variant: 'danger'
    })
  })
})
