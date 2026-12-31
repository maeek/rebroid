import { describe, expect, it } from 'vitest'
import { networkRangeAddress } from './network-model'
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
  it('writes a range with its prefix only when it has one', () => {
    const [first, second] = network('active').ipRanges
    expect(networkRangeAddress(first)).toBe('192.168.122.1/24')
    expect(networkRangeAddress(second)).toBe('fd00::1')
  })
})
