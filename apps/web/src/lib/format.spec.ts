import { describe, expect, it } from 'vitest'
import { formatClockTime, formatDateLocale } from './format'

describe('formatDateLocale', () => {
  it('reads missing and invalid values as the fallback', () => {
    expect(formatDateLocale(null)).toBe('unknown')
    expect(formatDateLocale(undefined)).toBe('unknown')
    expect(formatDateLocale('')).toBe('unknown')
    expect(formatDateLocale('not a date', '—')).toBe('—')
  })

  it('formats a valid value in the reader locale', () => {
    const value = '2026-12-13T09:15:00.000Z'
    expect(formatDateLocale(value)).toBe(new Date(value).toLocaleString())
  })
})

describe('formatClockTime', () => {
  it('shows hours and minutes in the reader locale', () => {
    const value = new Date('2026-12-13T09:15:00.000Z')
    expect(formatClockTime(value)).toBe(
      new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' }).format(value)
    )
    expect(formatClockTime(value.getTime())).toBe(formatClockTime(value))
  })
})
