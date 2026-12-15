import { describe, expect, it } from 'vitest'
import { egressRouteDown, reachesOnlyLocalAddresses } from './egress-route'

describe('egress route presentation', () => {
  it('treats a gateway that carries no traffic as down', () => {
    expect(egressRouteDown(null)).toBe(false)
    expect(egressRouteDown({ gatewayId: 'gw', gatewayName: 'VPN', state: 'connected' })).toBe(false)
    for (const state of ['reconnecting', 'container-stopped', 'tunnel-down'] as const) {
      expect(egressRouteDown({ gatewayId: 'gw', gatewayName: 'VPN', state })).toBe(true)
    }
  })
})

describe('destinations a gateway would not carry', () => {
  it('holds when every destination is a local address', () => {
    expect(reachesOnlyLocalAddresses([])).toBe(true)
    expect(reachesOnlyLocalAddresses(['10.0.0.0/24', '192.168.1.20/32', '172.20.0.0/16'])).toBe(true)
  })

  it('does not hold once a public address is approved', () => {
    expect(reachesOnlyLocalAddresses(['10.0.0.0/24', '203.0.113.10/32'])).toBe(false)
    expect(reachesOnlyLocalAddresses(['8.0.0.0/7'])).toBe(false)
    // A range wider than a private block reaches public addresses too.
    expect(reachesOnlyLocalAddresses(['10.0.0.0/7'])).toBe(false)
  })
})
