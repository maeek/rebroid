import { describe, expect, it } from 'vitest'
import { ipv4RangeSize } from './ipv4-range'

describe('ipv4RangeSize', () => {
  it('describes how many addresses a range covers', () => {
    expect(ipv4RangeSize('192.0.2.10/32')).toEqual({ kind: 'single' })
    expect(ipv4RangeSize('192.0.2.10')).toEqual({ kind: 'single' })
    expect(ipv4RangeSize('10.0.0.0/24')).toEqual({ kind: 'count', count: 256 })
    expect(ipv4RangeSize('0.0.0.0/0')).toEqual({ kind: 'all' })
    expect(ipv4RangeSize('10.0.0.0/40')).toBeUndefined()
  })
})
