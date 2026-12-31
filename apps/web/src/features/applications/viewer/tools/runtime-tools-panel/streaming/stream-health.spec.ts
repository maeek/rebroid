import { describe, expect, it } from 'vitest'
import { counterDelta } from './stream-health'

describe('counterDelta', () => {
  it('measures growth and treats a smaller value or a new attempt as a restart', () => {
    expect(counterDelta(12, 10)).toBe(2)
    expect(counterDelta(3, 10)).toBe(3)
    expect(counterDelta(12, 10, true)).toBe(12)
    expect(counterDelta(12, undefined)).toBe(0)
    expect(counterDelta(undefined, 10)).toBe(0)
  })
})
