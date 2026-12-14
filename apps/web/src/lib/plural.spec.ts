import { describe, expect, it } from 'vitest'
import { countLabel } from './plural'

describe('countLabel', () => {
  it('adds an s unless the count is one', () => {
    expect(countLabel(0, 'container')).toBe('0 containers')
    expect(countLabel(1, 'container')).toBe('1 container')
    expect(countLabel(2, 'container')).toBe('2 containers')
  })

  it('uses an irregular plural', () => {
    expect(countLabel(1, 'device needs', 'devices need')).toBe('1 device needs')
    expect(countLabel(3, 'entry', 'entries')).toBe('3 entries')
  })

  it('groups digits only when asked', () => {
    expect(countLabel(1204, 'error')).toBe('1204 errors')
    expect(countLabel(1204, 'error', undefined, { locale: true })).toBe(`${(1204).toLocaleString()} errors`)
  })
})
