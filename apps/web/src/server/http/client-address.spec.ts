import { describe, expect, it } from 'vitest'
import { clientAddressFromHeaders } from './client-address'

describe('client address', () => {
  it('reads the first forwarded address from fetch headers', () => {
    expect(clientAddressFromHeaders(new Headers({ 'x-forwarded-for': ' 192.0.2.1 , 10.0.0.1' }))).toBe('192.0.2.1')
  })
})
