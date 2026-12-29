import { describe, expect, it } from 'vitest'
import { historyPaths, nearestPoint, niceCeiling, summaryOf } from './history-model'

const window = { at: [0, 30, 60, 300, 330], from: 0, to: 600, bucketSeconds: 30 }

describe('niceCeiling', () => {
  it('ends a scale on a round number', () => {
    expect([0, 0.7, 1, 1.2, 61, 80.5].map(value => niceCeiling(value))).toEqual([1, 1, 1, 2, 100, 100])
  })

  it('ends bytes on a round number of their unit', () => {
    const mebibyte = 1024 ** 2
    expect(niceCeiling(45 * mebibyte, true)).toBe(50 * mebibyte)
    expect(niceCeiling(600 * mebibyte, true)).toBe(1024 * mebibyte)
    expect(niceCeiling(1024, true)).toBe(1024)
  })
})

describe('historyPaths', () => {
  it('leaves a time without measurements empty', () => {
    const { line, area } = historyPaths(window, [1, 2, 3, 4, 5], 5)
    expect(line.match(/M/g)).toHaveLength(2)
    expect(area.match(/Z/g)).toHaveLength(2)
  })

  it('goes on over one missed measurement', () => {
    expect(historyPaths(window, [1, null, 3, null, null], 5).line.match(/M/g)).toHaveLength(1)
  })

  it('draws a point alone, and nothing without points', () => {
    expect(historyPaths(window, [null, null, null, 4, null], 4)).toEqual({ line: 'M120.0 1.0 L120.0 1.0', area: '' })
    expect(historyPaths({ ...window, at: [] }, [], 4)).toEqual({ line: '', area: '' })
  })
})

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
