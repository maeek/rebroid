import { describe, expect, it } from 'vitest'
import { latestOf, liveWindowMs, transferredOf, withStoredPoints } from './live-history'

const point = (seconds: number, value: number | null = 1) => ({ time: seconds * 1000, value })
const secondsOf = (points: { time: number }[]) => points.map(({ time }) => time / 1000)

describe('withStoredPoints', () => {
  it('puts stored measurements before the live ones and into the time without any', () => {
    const live = [point(1000), point(1005), point(1200), point(1205)]
    const stored = [point(970), point(1000), point(1030), point(1100), point(1195)]
    expect(secondsOf(withStoredPoints(live, stored))).toEqual([970, 1000, 1005, 1030, 1100, 1200, 1205])
  })

  it('leaves out what is older than the window or was cleared', () => {
    const end = liveWindowMs / 1000 + 100
    const points = [point(90), point(100), point(300)]
    expect(secondsOf(withStoredPoints([point(end)], points))).toEqual([100, 300, end])
    expect(secondsOf(withStoredPoints([point(end)], points, 300_000))).toEqual([end])
  })
})

it('keeps the last known rate while a first sample has none', () => {
  expect(latestOf([point(0, 7), point(5, null)], ({ value }) => value)).toBe(7)
  expect(latestOf([point(5, null)], ({ value }) => value)).toBeNull()
})

it('adds up rates over the time since the point before', () => {
  expect(transferredOf([point(0, 50), point(5, 10), point(35, 2)], ({ value }) => value)).toBe(110)
})
