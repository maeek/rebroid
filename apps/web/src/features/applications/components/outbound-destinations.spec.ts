import { describe, expect, it } from 'vitest'
import {
  addOutboundDestinations,
  outboundDestinationError,
  parseOutboundDestinations,
  replaceOutboundDestinations
} from './outbound-destinations'

describe('IPv4 destination list', () => {
  it('normalizes individual addresses and deduplicates pasted entries', () => {
    expect(parseOutboundDestinations('10.0.0.0/16, 203.0.113.10\n10.0.0.0/16', true)).toEqual({
      cidrs: ['10.0.0.0/16', '203.0.113.10/32']
    })
  })

  it('accepts an empty list', () => {
    expect(parseOutboundDestinations(' \n ', false)).toEqual({ cidrs: [] })
  })

  it('identifies the invalid line', () => {
    expect(parseOutboundDestinations('10.0.0.1\n\n10.0.0.0/24/32', true)).toEqual({
      error: 'Line 3 has an invalid IPv4 address or range (10.0.0.0/24/32).'
    })
  })

  it('requires permission for ranges granting broad internet access', () => {
    expect(parseOutboundDestinations('203.0.0.0/17, 203.0.128.0/17', false).error).toMatch(
      /require internet access permission/
    )
  })
})

describe('Adding IPv4 destinations', () => {
  it('normalizes pasted entries and skips ones already listed', () => {
    expect(addOutboundDestinations(['10.0.0.0/16'], '10.0.0.0/16, 203.0.113.10 192.0.2.0/24', true)).toEqual({
      destinations: ['10.0.0.0/16', '203.0.113.10/32', '192.0.2.0/24']
    })
  })

  it('names the entry it could not read', () => {
    expect(addOutboundDestinations([], '10.0.0.1, example.com', true)).toEqual({
      error: 'example.com is not an IPv4 address or CIDR range.'
    })
  })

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
  it('normalizes and deduplicates the new list', () => {
    expect(replaceOutboundDestinations(['203.0.113.10', '203.0.113.10/32', '10.0.0.0/16'], true)).toEqual({
      destinations: ['203.0.113.10/32', '10.0.0.0/16']
    })
  })

  it('rejects broad ranges without internet permission', () => {
    expect(replaceOutboundDestinations(['0.0.0.0/1'], false).error).toMatch(/require internet access permission/)
  })

  it('names an invalid entry', () => {
    expect(outboundDestinationError('10.0.0.0/24/32')).toBe('10.0.0.0/24/32 is not an IPv4 address or CIDR range.')
    expect(outboundDestinationError('10.0.0.1')).toBeUndefined()
  })
})
