// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest'
import { defaultAgentAddress } from './agent-address'

afterEach(() => vi.unstubAllGlobals())

const at = (hostname: string) => {
  vi.stubGlobal('location', { hostname })
  return defaultAgentAddress()
}

describe('the default Rebroid address', () => {
  it('is the host name of the page', () => {
    expect(at('rebroid.example.com')).toBe('rebroid.example.com')
    expect(at('192.0.2.5')).toBe('192.0.2.5')
  })

  it.each(['localhost', 'rebroid.localhost', '127.0.0.1', '[::1]'])(
    'is empty on %s, which no agent can reach',
    name => {
      expect(at(name)).toBe('')
    }
  )
})
