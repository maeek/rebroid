import { describe, expect, it } from 'vitest'
import { graphScaleMax, nearestPoint, niceCeiling } from './stream-graph-drawing'
import type { StreamHistoryPoint } from './stream-health'

const point = (at: number, patch: Partial<StreamHistoryPoint> = {}): StreamHistoryPoint => ({
  at,
  health: 'live',
  transport: 'webrtc',
  droppedFrames: 0,
  afterGap: false,
  ...patch
})

describe('stream graph scales', () => {
  it('rounds the scale up to a 1, 2 or 5 step', () => {
    expect(niceCeiling(0)).toBe(1)
    expect(niceCeiling(0.3)).toBe(0.5)
    expect(niceCeiling(3.2)).toBe(5)
    expect(niceCeiling(61)).toBe(100)
    expect(niceCeiling(180)).toBe(200)
  })

  it('keeps a floor so quiet streams do not magnify noise', () => {
    expect(graphScaleMax('fps', [point(1, { presentedFps: 2 })])).toBe(50)
    expect(graphScaleMax('fps', [point(1, { presentedFps: 60, sourceFps: 61 })])).toBe(100)
    expect(graphScaleMax('drops', [point(1, { droppedFrames: 12 })])).toBe(20)
  })

  it('leaves idle samples out of the frame rate scale', () => {
    expect(graphScaleMax('bitrate', [point(1, { health: 'idle', bitrateMbps: 40 })])).toBe(1)
  })
})

describe('nearestPoint', () => {
  const points = [point(1_000), point(2_000), point(3_000), point(10_000)]

  it('finds the sample closest to a time', () => {
    expect(nearestPoint(points, 1_900)?.at).toBe(2_000)
    expect(nearestPoint(points, 2_400)?.at).toBe(2_000)
    expect(nearestPoint(points, 9_000)?.at).toBe(10_000)
  })

  it('finds nothing inside a gap or outside the history', () => {
    expect(nearestPoint(points, 6_500)).toBeUndefined()
    expect(nearestPoint([], 1_000)).toBeUndefined()
  })
})
