import { describe, expect, it } from 'vitest'
import { pluralCategory } from './plural'

describe('pluralCategory', () => {
  it('uses the English one and other forms', () => {
    expect(pluralCategory(1, 'en')).toBe('one')
    expect(pluralCategory(0, 'en')).toBe('other')
    expect(pluralCategory(5, 'en')).toBe('other')
  })

  it('uses the Polish one, few, many and other forms', () => {
    expect(pluralCategory(1, 'pl')).toBe('one')
    expect(pluralCategory(3, 'pl')).toBe('few')
    expect(pluralCategory(22, 'pl')).toBe('few')
    expect(pluralCategory(5, 'pl')).toBe('many')
    expect(pluralCategory(12, 'pl')).toBe('many')
    expect(pluralCategory(1.5, 'pl')).toBe('other')
  })
})
