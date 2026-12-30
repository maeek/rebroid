import { describe, expect, it } from 'vitest'
import { getColumnLabel, getCompactSlot } from './data-grid-slots'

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

describe('getColumnLabel', () => {
  it('is the header, unless the column says otherwise', () => {
    expect(getColumnLabel({ header: 'Name' })).toBe('Name')
    expect(getColumnLabel({ header: '#', meta: { label: 'Order' } })).toBe('Order')
    expect(getColumnLabel({ header: 'Result', meta: { label: null } })).toBeUndefined()
  })

  it('is nothing for a header that is no text', () => {
    expect(getColumnLabel({ header: () => null })).toBeUndefined()
    expect(getColumnLabel({ header: '' })).toBeUndefined()
  })
})
