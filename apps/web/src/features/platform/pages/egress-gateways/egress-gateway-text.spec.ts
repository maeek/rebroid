import { describe, expect, it } from 'vitest'
import { exitLocationText } from './egress-gateway-text'

describe('egress gateway text', () => {
  it('names the exit country in the locale and keeps values that are not region codes', () => {
    expect(exitLocationText('185.65.134.7', 'SE', 'en')).toBe('185.65.134.7 · Sweden')
    expect(exitLocationText('185.65.134.7', 'SE', 'pl')).toBe('185.65.134.7 · Szwecja')
    expect(exitLocationText('185.65.134.7', 'Atlantis', 'pl')).toBe('185.65.134.7 · Atlantis')
    expect(exitLocationText('185.65.134.7', null, 'pl')).toBe('185.65.134.7')
    expect(exitLocationText(null, 'SE', 'pl')).toBeNull()
  })
})
