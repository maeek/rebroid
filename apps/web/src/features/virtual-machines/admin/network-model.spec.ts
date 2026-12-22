import { describe, expect, it } from 'vitest'
import {
  networkBulkTargets,
  networkDhcpRanges,
  networkHref,
  networkPowerAction,
  networkRangeAddress
} from './network-model'
import type { VirtualMachineNetwork } from '@/shared/contracts/virtual-machines'

const network = (state: VirtualMachineNetwork['state'], overrides: Partial<VirtualMachineNetwork> = {}) =>
  ({
    hostId: 'lab 1',
    uuid: 'n-1',
    name: 'default',
    state,
    autostart: true,
    forward: 'nat',
    bridge: 'virbr0',
    ipRanges: [
      {
        family: 'ipv4',
        address: '192.168.122.1',
        prefix: 24,
        dhcpRanges: [{ start: '192.168.122.2', end: '192.168.122.254' }]
      },
      { family: 'ipv6', address: 'fd00::1', prefix: null, dhcpRanges: [] }
    ],
    ...overrides
  }) satisfies VirtualMachineNetwork

describe('network model', () => {
  it('links a network by its encoded host and uuid', () => {
    expect(networkHref(network('active'))).toBe('/admin/virtual-machines/networks/lab%201/n-1')
  })

  it('writes a range with its prefix only when it has one', () => {
    const [first, second] = network('active').ipRanges
    expect(networkRangeAddress(first)).toBe('192.168.122.1/24')
    expect(networkRangeAddress(second)).toBe('fd00::1')
  })

  it('lists the DHCP ranges of every address range', () => {
    expect(networkDhcpRanges(network('active'))).toEqual(['192.168.122.2 – 192.168.122.254'])
  })

  it('offers stop for an active network and start for an inactive one', () => {
    expect(networkPowerAction(network('active'))).toBe('stop')
    expect(networkPowerAction(network('inactive'))).toBe('start')
  })

  it('splits a selection into the networks each bulk action applies to', () => {
    const active = network('active', { uuid: 'a' })
    const inactive = network('inactive', { uuid: 'b' })
    expect(networkBulkTargets([active, inactive])).toEqual({ start: [inactive], stop: [active], delete: [inactive] })
  })
})
