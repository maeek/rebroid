import { describe, expect, it } from 'vitest'
import { addGateway, updateListedGateway, withExitIpTest, withoutGateways } from './egress-gateway-list'
import type { EgressGateway, EgressGatewayList } from '@/shared/contracts/egress-gateways'

const gateway = (id: string, overrides: Partial<EgressGateway> = {}): EgressGateway => ({
  id,
  name: id,
  sourceType: 'container',
  containerName: `gluetun-${id}`,
  containerId: null,
  composeService: null,
  composeNetworks: [],
  keepAttached: false,
  state: 'connected',
  stateReason: null,
  problem: null,
  egressNetworkName: `rebroid-egress-${id}`,
  gatewayIp: '172.30.1.2',
  lastExitIp: null,
  lastExitCountry: null,
  lastTestedAt: null,
  deviceCount: 0,
  createdAt: '2026-12-13T09:00:00.000Z',
  updatedAt: '2026-12-13T09:00:00.000Z',
  ...overrides
})

const list: EgressGatewayList = {
  availability: { available: true, reason: null },
  gateways: [gateway('se'), gateway('nl', { state: 'tunnel-down' })]
}

const test = { exitIp: '45.83.220.10', country: 'NL', testedAt: '2026-12-13T10:10:00.000Z' }

describe('egress gateway list updates', () => {
  it('adds a created gateway, or replaces it once a refresh already listed it', () => {
    const created = gateway('de', { state: 'reconnecting' })
    expect(addGateway(list, created).gateways.map(item => item.id)).toEqual(['se', 'nl', 'de'])
    const listed = addGateway(addGateway(list, created), { ...created, state: 'connected' })
    expect(listed.gateways.map(item => [item.id, item.state])).toEqual([
      ['se', 'connected'],
      ['nl', 'tunnel-down'],
      ['de', 'connected']
    ])
  })

  it('records a test on the listed gateway without bringing back stale fields', () => {
    const refreshed = updateListedGateway(list, gateway('nl', { state: 'connected' }))
    const tested = withExitIpTest(refreshed, 'nl', test).gateways[1]
    expect(tested).toMatchObject({ state: 'connected', lastExitIp: '45.83.220.10', lastExitCountry: 'NL' })
  })

  it('leaves the list unchanged when a test or rebuild result arrives for a gateway no longer listed', () => {
    const afterDelete = withoutGateways(list, new Set(['nl']))
    expect(withExitIpTest(afterDelete, 'nl', test)).toBe(afterDelete)
    expect(updateListedGateway(afterDelete, gateway('nl', { state: 'reconnecting' }))).toBe(afterDelete)
    expect(afterDelete.gateways.map(item => item.id)).toEqual(['se'])
  })

  it('keeps the same list when nothing it deletes is listed', () => {
    expect(withoutGateways(list, new Set(['de']))).toBe(list)
  })
})
