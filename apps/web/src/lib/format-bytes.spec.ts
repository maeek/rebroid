import { describe, expect, it } from 'vitest'
import { formatBytes } from './format-bytes'

describe('formatBytes', () => {
  it('prints two decimals by default', () => {
    expect(formatBytes(0)).toBe('0 B')
    expect(formatBytes(1536)).toBe('1.50 KB')
    expect(formatBytes(18 * 1024 ** 3)).toBe('18.00 GB')
  })

  it('prints compact values without trailing zeros', () => {
    const compact = (bytes: number) => formatBytes(bytes, { precision: 'compact' })
    expect(compact(0)).toBe('0 B')
    expect(compact(-1)).toBe('0 B')
    expect(compact(512)).toBe('512 B')
    expect(compact(2048)).toBe('2 KB')
    expect(compact(6.4 * 1024 ** 3)).toBe('6.4 GB')
    expect(compact(18 * 1024 ** 3)).toBe('18 GB')
    expect(compact(2 * 1024 ** 5)).toBe('2048 TB')
  })
})
