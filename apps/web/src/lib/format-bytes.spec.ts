import { describe, expect, it } from 'vitest'
import { formatByteRate, formatBytes, formatGigabytes, formatMemorySize } from './format-bytes'

describe('formatBytes', () => {
  it('prints two decimals by default', () => {
    expect(formatBytes(0)).toBe('0 B')
    expect(formatBytes(Number.NaN)).toBe('0 B')
    expect(formatBytes(1024)).toBe('1.00 KB')
    expect(formatBytes(1536)).toBe('1.50 KB')
    expect(formatBytes(18 * 1024 ** 3)).toBe('18.00 GB')
    expect(formatBytes(1024 ** 5)).toBe('1024.00 TB')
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

  it('uses the reader locale for the number and keeps the unit', () => {
    expect(formatBytes(1536, { locale: 'pl' })).toBe('1,50 KB')
    expect(formatBytes(6.4 * 1024 ** 3, { precision: 'compact', locale: 'pl' })).toBe('6,4 GB')
    expect(formatBytes(0, { locale: 'pl' })).toBe('0 B')
  })
})

describe('formatByteRate', () => {
  it('rounds to whole bytes per second', () => {
    expect(formatByteRate(2048)).toBe('2.00 KB/s')
    expect(formatByteRate(0.4)).toBe('0 B/s')
    expect(formatByteRate(2048, 'pl')).toBe('2,00 KB/s')
  })
})

describe('formatGigabytes', () => {
  it('always uses gigabytes with one decimal', () => {
    expect(formatGigabytes(20 * 1024 ** 3)).toBe('20.0 GB')
    expect(formatGigabytes(512 * 1024 ** 2)).toBe('0.5 GB')
    expect(formatGigabytes(512 * 1024 ** 2, 'pl')).toBe('0,5 GB')
  })
})

describe('formatMemorySize', () => {
  it('switches from MiB to GiB at one gibibyte', () => {
    expect(formatMemorySize(16 * 1024 ** 3)).toBe('16 GiB')
    expect(formatMemorySize(1.5 * 1024 ** 3)).toBe('1.5 GiB')
    expect(formatMemorySize(512 * 1024 ** 2)).toBe('512 MiB')
    expect(formatMemorySize(1536 * 1024 ** 3)).toBe('1,536 GiB')
    expect(formatMemorySize(1.5 * 1024 ** 3, 'pl')).toBe('1,5 GiB')
    expect(formatMemorySize(15360 * 1024 ** 3, 'pl')).toBe('15\u00a0360 GiB')
  })
})
