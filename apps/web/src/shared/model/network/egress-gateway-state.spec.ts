import { describe, expect, it } from 'vitest'
import { egressGatewayStatePresentation } from './egress-gateway-state'

describe('egress gateway state presentation', () => {
  it('names each state the way the operator guide does and flags the ones without internet', () => {
    expect(
      (['connected', 'reconnecting', 'container-stopped', 'tunnel-down', 'setup-required', 'failed'] as const).map(
        state => {
          const { label, tone, routesTraffic } = egressGatewayStatePresentation(state)
          return [label, tone, routesTraffic]
        }
      )
    ).toEqual([
      ['Connected', 'success', true],
      ['Reconnecting', 'info', false],
      ['Container stopped', 'warning', false],
      ['Tunnel down', 'danger', false],
      ['Setup required', 'warning', false],
      ['Failing', 'danger', false]
    ])
    expect(egressGatewayStatePresentation('tunnel-down').description).toMatch(/no internet/)
  })
})
