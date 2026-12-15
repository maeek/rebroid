import { renderHook } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { withIntl } from '@/test/intl-provider'
import { useFormatters } from './use-formatters'

const value = '2026-12-13T09:15:00.000Z'
const now = Date.parse('2026-12-13T09:20:00.000Z')

describe('useFormatters', () => {
  it('formats in English by default', () => {
    const { result } = renderHook(() => useFormatters())
    const format = result.current
    expect(format.bytes(1536)).toBe('1.50 KB')
    expect(format.byteRate(2048)).toBe('2.00 KB/s')
    expect(format.duration(1500)).toBe('1.5 s')
    expect(format.uptime((2 * 3600 + 14 * 60) * 1000)).toBe('2h 14m')
    expect(format.relativeTime(value, now)).toBe('5 min. ago')
    expect(format.number(12_040)).toBe('12,040')
    expect(format.clockTime(new Date(value))).toBe('09:15 AM')
    expect(format.dateTime(value)).toBe('Dec 13, 2026, 09:15:00 AM')
  })

  it('formats in the active language', () => {
    const { result } = renderHook(() => useFormatters(), { wrapper: withIntl('pl') })
    const format = result.current
    expect(format.bytes(1536)).toBe('1,50 KB')
    expect(format.duration(1500)).toBe('1,5 s')
    expect(format.uptime((2 * 3600 + 14 * 60) * 1000)).toBe('2 h i 14 min')
    expect(format.relativeTime(value, now)).toBe('5 min temu')
    expect(format.number(12_040)).toBe('12 040')
    expect(format.clockTime(new Date(value))).toBe('09:15')
    expect(format.dateTime(value)).toBe('13 gru 2026, 09:15:00')
  })

  it('reads a missing or invalid date as the fallback', () => {
    const { result } = renderHook(() => useFormatters())
    expect(result.current.dateTime(null)).toBe('—')
    expect(result.current.dateTime('not a date', 'unknown')).toBe('unknown')
  })
})
