import { describe, expect, it } from 'vitest'
import { ipv4RangeSizeLabel } from './ipv4-range'

describe('ipv4RangeSizeLabel', () => {
  it('describes how many addresses a range covers', () => {
    expect(ipv4RangeSizeLabel('192.0.2.10/32')).toBe('Single address')
    expect(ipv4RangeSizeLabel('192.0.2.10')).toBe('Single address')
    expect(ipv4RangeSizeLabel('10.0.0.0/24')).toBe('256 addresses')
    expect(ipv4RangeSizeLabel('10.20.0.0/16')).toBe('65,536 addresses')
    expect(ipv4RangeSizeLabel('0.0.0.0/0')).toBe('All IPv4 addresses')
    expect(ipv4RangeSizeLabel('10.0.0.0/40')).toBeUndefined()
  })
})
