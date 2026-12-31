import { describe, expect, it } from 'vitest'
import { nearestPoint, summaryOf } from './history-model'

const window = { at: [0, 30, 60, 300, 330], from: 0, to: 600, bucketSeconds: 30 }

describe('nearestPoint', () => {
  it('finds the point at a place, and none in a gap', () => {
    expect(nearestPoint(window, 0.06)).toBe(1)
    expect(nearestPoint(window, 0.3)).toBeNull()
    expect(nearestPoint({ ...window, at: [] }, 0.5)).toBeNull()
  })
})

it('sums up only what was measured', () => {
  expect(summaryOf([10, null, 30])).toEqual({ average: 20, peak: 30, last: 30 })
  expect(summaryOf([null])).toBeNull()
})
