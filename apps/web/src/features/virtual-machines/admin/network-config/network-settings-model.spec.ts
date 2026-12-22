import { expect, it } from 'vitest'
import { localErrors, type NetworkSettings } from './network-settings-model'

const withReservation = (family: 'ipv4' | 'ipv6', name: string | null): NetworkSettings => ({
  forward: { mode: 'nat', device: null, interfaces: [], natPorts: null },
  bridge: { name: 'virbr0', stp: true, delay: 0 },
  mtu: null,
  domain: { name: null, localOnly: false },
  ips: [
    {
      family,
      address: family === 'ipv4' ? '192.168.50.1' : 'fd00::1',
      prefix: family === 'ipv4' ? 24 : 64,
      dhcp: { ranges: [], hosts: [{ mac: null, name, ip: family === 'ipv4' ? '192.168.50.9' : 'fd00::9' }] }
    }
  ],
  dns: { enabled: true, forwarders: [], hosts: [] },
  portGroups: [],
  bandwidth: { inbound: null, outbound: null }
})

it('asks for what identifies a reservation at a field the family has', () => {
  expect(localErrors(withReservation('ipv4', null), 'nat')).toEqual({ 'ips.0.dhcp.hosts.0.mac': ['required'] })
  expect(localErrors(withReservation('ipv6', null), 'nat')).toEqual({ 'ips.0.dhcp.hosts.0.name': ['required'] })
  expect(localErrors(withReservation('ipv6', 'db'), 'nat')).toEqual({})
})
