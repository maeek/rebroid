// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest'
import { defaultAgentAddress } from './agent-address'

afterEach(() => vi.unstubAllGlobals())

const at = (origin: string) => {
  vi.stubGlobal('location', new URL(origin))
  return defaultAgentAddress()
}

describe('the default Rebroid address', () => {
  it('is the origin of the page', () => {
    expect(at('https://rebroid.example.com/admin')).toBe('https://rebroid.example.com')
    expect(at('https://192.0.2.5:3443')).toBe('https://192.0.2.5:3443')
  })

  it.each(['localhost', 'rebroid.localhost', '127.0.0.1', '[::1]'])(
    'is empty on %s, which no agent can reach',
    name => {
      expect(at(`https://${name}:3443`)).toBe('')
    }
  )
})
