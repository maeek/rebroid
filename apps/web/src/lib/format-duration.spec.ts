import { describe, expect, it } from 'vitest'
import { formatDuration, formatUptime } from './format-duration'

describe('formatDuration', () => {
  it('reads milliseconds under a second, then seconds with one decimal', () => {
    expect(formatDuration(249.6)).toBe('250 ms')
    expect(formatDuration(1500)).toBe('1.5 s')
    expect(formatDuration(75_000)).toBe('75.0 s')
  })

  it('keeps raw milliseconds when asked', () => {
    expect(formatDuration(249.6, { roundMilliseconds: false })).toBe('249.6 ms')
  })

  it('drops the decimal and switches to minutes at the given thresholds', () => {
    const metrics = { wholeSecondsFrom: 10_000, minutesFrom: 60_000 }
    expect(formatDuration(9_950, metrics)).toBe('9.9 s')
    expect(formatDuration(12_400, metrics)).toBe('12 s')
    expect(formatDuration(150_000, metrics)).toBe('3 min')
  })

  it('leaves out the space in compact form', () => {
    expect(formatDuration(42, { compact: true })).toBe('42ms')
    expect(formatDuration(1500, { compact: true })).toBe('1.5s')
  })

  it('writes the decimal the reader locale way', () => {
    expect(formatDuration(1500, { locale: 'pl' })).toBe('1,5 s')
    expect(formatDuration(150_000, { minutesFrom: 60_000, locale: 'pl' })).toBe('3 min')
  })
})

describe('formatUptime', () => {
  it('shows the two most significant units', () => {
    expect(formatUptime(0)).toBe('0s')
    expect(formatUptime(45_000)).toBe('45s')
    expect(formatUptime((2 * 3600 + 14 * 60 + 5) * 1000)).toBe('2h 14m')
    expect(formatUptime((3 * 86_400 + 4 * 3600) * 1000)).toBe('3d 4h')
  })

  it('drops seconds at minute resolution', () => {
    expect(formatUptime(45_000, 'minutes')).toBe('<1m')
    expect(formatUptime((5 * 60 + 12) * 1000, 'minutes')).toBe('5m')
    expect(formatUptime((2 * 3600 + 14 * 60 + 5) * 1000, 'minutes')).toBe('2h 14m')
  })

  it('uses the reader locale units', () => {
    expect(formatUptime(0, 'seconds', 'pl')).toBe('0 s')
    expect(formatUptime((2 * 3600 + 14 * 60 + 5) * 1000, 'seconds', 'pl')).toBe('2 h i 14 min')
    expect(formatUptime((3 * 86_400 + 4 * 3600) * 1000, 'seconds', 'pl')).toBe('3 d. i 4 h')
    expect(formatUptime(45_000, 'minutes', 'pl')).toBe('<1 min')
  })
})
