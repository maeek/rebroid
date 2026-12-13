import { describe, expect, it } from 'vitest'
import { egressComposeSnippet } from './egress-gateway-setup'

describe('egress gateway setup', () => {
  it("declares the egress network as external on the container's compose service with its fixed address", () => {
    expect(
      egressComposeSnippet({
        composeService: 'surfshark',
        containerName: 'torrents-surfshark-1',
        egressNetworkName: 'rebroid-egress-0809559347ac',
        gatewayIp: '172.23.0.2'
      })
    ).toBe(
      [
        'services:',
        '  surfshark:',
        '    networks:',
        '      default: {}',
        '      rebroid-egress-0809559347ac:',
        '        ipv4_address: 172.23.0.2',
        'networks:',
        '  rebroid-egress-0809559347ac:',
        '    external: true',
        ''
      ].join('\n')
    )
  })

  it('names the container when Compose did not create it and leaves out an unknown address', () => {
    const snippet = egressComposeSnippet({
      composeService: null,
      containerName: 'gluetun',
      egressNetworkName: 'rebroid-egress-1',
      gatewayIp: null
    })
    expect(snippet).toContain('  gluetun:')
    expect(snippet).not.toContain('ipv4_address')
  })
})
