import { describe, expect, it } from 'vitest'
import { formatRelativeTime } from './relative-time'

const now = Date.parse('2026-12-09T12:00:00Z')

describe('formatRelativeTime', () => {
  it.each([
    ['2026-12-09T11:59:40Z', 'now'],
    ['2026-12-09T11:55:00Z', '5 min. ago'],
    ['2026-12-09T09:00:00Z', '3 hr. ago'],
    ['2026-12-08T12:00:00Z', 'yesterday'],
    ['2026-11-29T12:00:00Z', '10 days ago'],
    ['2026-09-09T12:00:00Z', '3 mo. ago'],
    ['2024-12-09T12:00:00Z', '2 yr. ago'],
    ['2026-12-09T14:00:00Z', 'in 2 hr.']
  ])('describes %s as %s', (value, expected) => {
    expect(formatRelativeTime(value, now)).toBe(expected)
  })

  it.each([
    ['2026-12-09T11:59:40Z', 'teraz'],
    ['2026-12-09T11:55:00Z', '5 min temu'],
    ['2026-12-08T12:00:00Z', 'wczoraj'],
    ['2026-11-29T12:00:00Z', '10 dni temu'],
    ['2026-12-09T14:00:00Z', 'za 2 godz.']
  ])('describes %s as %s in Polish', (value, expected) => {
    expect(formatRelativeTime(value, now, 'pl')).toBe(expected)
  })

  it('leaves invalid dates undescribed', () => {
    expect(formatRelativeTime('not a date', now)).toBeUndefined()
  })
})
