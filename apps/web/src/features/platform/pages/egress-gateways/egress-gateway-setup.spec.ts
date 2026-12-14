import { describe, expect, it } from 'vitest'
import { egressComposeSnippet } from './egress-gateway-setup'

describe('egress gateway setup', () => {
  it('keeps the networks a service lists and adds the egress network with its fixed address', () => {
    expect(
      egressComposeSnippet({
        composeService: 'surfshark',
        composeNetworks: [{ name: 'network0', external: false }],
        containerName: 'torrents-surfshark-1',
        egressNetworkName: 'rebroid-egress-0809559347ac',
        gatewayIp: '172.23.0.2'
      })
    ).toBe(
      [
        'services:',
        '  surfshark:',
        '    networks:',
        '      network0: {}',
        '      rebroid-egress-0809559347ac:',
        '        ipv4_address: 172.23.0.2',
        'networks:',
        '  rebroid-egress-0809559347ac:',
        '    external: true',
        ''
      ].join('\n')
    )
  })

  it('keeps several networks, external ones by their own name', () => {
    const snippet = egressComposeSnippet({
      composeService: 'vpn',
      composeNetworks: [
        { name: 'default', external: false },
        { name: 'proxy', external: true }
      ],
      containerName: 'vpn-1',
      egressNetworkName: 'rebroid-egress-1',
      gatewayIp: null
    })
    expect(snippet).toContain('      default: {}\n      proxy: {}\n      rebroid-egress-1:\n')
  })

  it('uses the default network and the container name when Compose did not create it, without an unknown address', () => {
    const snippet = egressComposeSnippet({
      composeService: null,
      composeNetworks: [],
      containerName: 'gluetun',
      egressNetworkName: 'rebroid-egress-1',
      gatewayIp: null
    })
    expect(snippet).toContain('  gluetun:\n    networks:\n      default: {}\n')
    expect(snippet).not.toContain('ipv4_address')
  })
})
