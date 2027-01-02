import { describe, expect, it } from 'vitest'
import { clientAddressFromHeaders, clientNetwork } from './client-address'

describe('client address', () => {
  it('reads the first forwarded address from fetch headers', () => {
    expect(clientAddressFromHeaders(new Headers({ 'x-forwarded-for': ' 192.0.2.1 , 10.0.0.1' }))).toBe('192.0.2.1')
  })

  it('counts a whole IPv6 /64 as one client, and an IPv4 address written as IPv6 as itself', () => {
    for (const address of ['2001:db8:0:1::1', '2001:DB8::1:ffff:0:0:2', '2001:db8:0:1:2:3:4:5'])
      expect(clientNetwork(address), address).toBe('2001:db8:0:1::/64')
    expect(clientNetwork('2001:db8:0:2::1')).not.toBe(clientNetwork('2001:db8:0:1::1'))
    expect(clientNetwork('::1')).toBe('0:0:0:0::/64')
    expect(clientNetwork('fe80::1%eth0')).toBe('fe80:0:0:0::/64')
    expect(clientNetwork('::ffff:192.0.2.1')).toBe('192.0.2.1')
    for (const address of ['192.0.2.1', 'unknown']) expect(clientNetwork(address)).toBe(address)
  })
})
