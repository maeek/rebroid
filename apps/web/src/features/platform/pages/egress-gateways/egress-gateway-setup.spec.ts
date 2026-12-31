import { describe, expect, it } from 'vitest'
import { egressComposeSnippet } from './egress-gateway-setup'

describe('egress gateway setup', () => {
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
})
