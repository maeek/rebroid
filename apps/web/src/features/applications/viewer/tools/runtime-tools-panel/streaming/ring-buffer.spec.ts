import { describe, expect, it } from 'vitest'
import { RingBuffer } from './ring-buffer'

describe('RingBuffer', () => {
  it('keeps items in insertion order until it fills', () => {
    const buffer = new RingBuffer<number>(3)
    buffer.push(1)
    buffer.push(2)
    expect(buffer.size).toBe(2)
    expect(buffer.toArray()).toEqual([1, 2])
    expect(buffer.at(0)).toBe(1)
    expect(buffer.at(-1)).toBe(2)
    expect(buffer.at(2)).toBeUndefined()
  })

  it('overwrites the oldest item once full, so its size never exceeds capacity', () => {
    const buffer = new RingBuffer<number>(3)
    for (let value = 1; value <= 1_000; value += 1) buffer.push(value)
    expect(buffer.size).toBe(3)
    expect(buffer.toArray()).toEqual([998, 999, 1_000])
    expect(buffer.at(0)).toBe(998)
    expect(buffer.at(-1)).toBe(1_000)
    expect(buffer.at(-4)).toBeUndefined()
  })

  it('starts over after clear', () => {
    const buffer = new RingBuffer<string>(2)
    buffer.push('a')
    buffer.push('b')
    buffer.push('c')
    buffer.clear()
    expect(buffer.size).toBe(0)
    expect(buffer.toArray()).toEqual([])
    buffer.push('d')
    expect(buffer.toArray()).toEqual(['d'])
  })

  it.each([0, -1, 1.5, Number.NaN])('rejects capacity %s', capacity => {
    expect(() => new RingBuffer(capacity)).toThrow(RangeError)
  })
})
