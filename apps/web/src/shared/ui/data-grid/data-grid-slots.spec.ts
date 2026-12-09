import { describe, expect, it } from 'vitest'
import { getCompactSlot } from './data-grid-slots'

describe('getCompactSlot', () => {
  it('maps phone placements onto the narrow layout slots', () => {
    expect(getCompactSlot({ mobile: 'title' })).toBe('title')
    expect(getCompactSlot({ mobile: 'subtitle' })).toBe('details')
    expect(getCompactSlot({ mobile: 'trailing' })).toBe('status')
    expect(getCompactSlot({ mobile: 'hidden' })).toBeUndefined()
    expect(getCompactSlot(undefined)).toBeUndefined()
  })

  it('keeps an explicit compact slot over the phone placement', () => {
    expect(getCompactSlot({ compactSlot: 'control', mobile: 'subtitle' })).toBe('control')
  })
})
