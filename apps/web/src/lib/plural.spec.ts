import { describe, expect, it } from 'vitest'
import { countLabel, pluralCategory } from './plural'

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
    expect(countLabel(12_040, 'error', undefined, { locale: 'en' })).toBe('12,040 errors')
  })
})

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
