import { describe, expect, it } from 'vitest'
import { clientAddressFromHeaders } from './client-address'

describe('client address', () => {
  it('reads the first forwarded address from fetch headers', () => {
    expect(clientAddressFromHeaders(new Headers({ 'x-forwarded-for': ' 192.0.2.1 , 10.0.0.1' }))).toBe('192.0.2.1')
  })

  it('reads the first forwarded address from a Node header record', () => {
    expect(clientAddressFromHeaders({ 'x-forwarded-for': ['192.0.2.2, 10.0.0.1', '192.0.2.3'] })).toBe('192.0.2.2')
    expect(clientAddressFromHeaders({ 'x-forwarded-for': '192.0.2.4' })).toBe('192.0.2.4')
  })

  it.each([undefined, new Headers(), {}, { 'x-forwarded-for': ' , 10.0.0.1' }])(
    'reports an unknown address without a usable header (%#)',
    headers => {
      expect(clientAddressFromHeaders(headers)).toBe('unknown')
    }
  )
})
