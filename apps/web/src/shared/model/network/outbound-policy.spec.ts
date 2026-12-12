import { describe, expect, it } from 'vitest'
import { outboundAccessLabel, outboundAccessMode, outboundAccessPolicy } from './outbound-policy'

describe('outbound access modes', () => {
  it.each([
    [{ enabled: true, allowInternet: false }, 'approved', 'Approved destinations only'],
    [{ enabled: true, allowInternet: true }, 'internet', 'Internet only'],
    [{ enabled: false, allowInternet: false }, 'unrestricted', 'Unrestricted'],
    [{ enabled: false, allowInternet: true }, 'unrestricted', 'Unrestricted']
  ] as const)('reads %o as %s', (policy, mode, label) => {
    expect(outboundAccessMode(policy)).toBe(mode)
    expect(outboundAccessLabel(policy)).toBe(label)
  })

  it('stores each mode as policy flags', () => {
    expect(outboundAccessPolicy('approved')).toEqual({ networkPolicyEnabled: true, networkPolicyAllowInternet: false })
    expect(outboundAccessPolicy('internet')).toEqual({ networkPolicyEnabled: true, networkPolicyAllowInternet: true })
    expect(outboundAccessPolicy('unrestricted')).toEqual({
      networkPolicyEnabled: false,
      networkPolicyAllowInternet: false
    })
  })
})
