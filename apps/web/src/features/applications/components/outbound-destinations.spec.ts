import { describe, expect, it } from 'vitest'
import { addOutboundDestinations, outboundDestinationError, replaceOutboundDestinations } from './outbound-destinations'

describe('Adding IPv4 destinations', () => {
  it('reports an empty field or a duplicate', () => {
    expect(addOutboundDestinations([], '  ', true).error).toBe('Enter an IPv4 address or CIDR range.')
    expect(addOutboundDestinations(['10.0.0.1/32'], '10.0.0.1', true).error).toBe(
      'This destination is already allowed.'
    )
  })

  it('requires permission when the combined list grants broad internet access', () => {
    expect(addOutboundDestinations(['203.0.0.0/17'], '203.0.128.0/17', false).error).toMatch(
      /require internet access permission/
    )
  })
})

describe('Replacing IPv4 destinations', () => {
  it('rejects broad ranges without internet permission', () => {
    expect(replaceOutboundDestinations(['0.0.0.0/1'], false).error).toMatch(/require internet access permission/)
  })

  it('names an invalid entry', () => {
    expect(outboundDestinationError('10.0.0.0/24/32')).toBe('10.0.0.0/24/32 is not an IPv4 address or CIDR range.')
    expect(outboundDestinationError('10.0.0.1')).toBeUndefined()
  })
})
