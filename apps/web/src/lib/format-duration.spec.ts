import { describe, expect, it } from 'vitest'
import { formatUptime } from './format-duration'

describe('formatUptime', () => {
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
