import { describe, expect, it } from 'vitest'
import { formatByteRate, formatUptime } from './platform-detail-parts'

describe('platform detail formatting', () => {
  it('formats network rates and uptime', () => {
    expect(formatByteRate(2048)).toBe('2.00 KB/s')
    expect(formatUptime(0)).toBe('0s')
    expect(formatUptime(45_000)).toBe('45s')
    expect(formatUptime((2 * 3600 + 14 * 60 + 5) * 1000)).toBe('2h 14m')
    expect(formatUptime((3 * 86_400 + 4 * 3600) * 1000)).toBe('3d 4h')
    expect(formatUptime(45_000, 'minutes')).toBe('<1m')
    expect(formatUptime((5 * 60 + 12) * 1000, 'minutes')).toBe('5m')
    expect(formatUptime((2 * 3600 + 14 * 60 + 5) * 1000, 'minutes')).toBe('2h 14m')
  })
})
