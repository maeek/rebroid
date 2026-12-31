import { describe, expect, it } from 'vitest'
import { graphScaleMax, nearestPoint } from './stream-graph-drawing'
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
  it('keeps a floor so quiet streams do not magnify noise', () => {
    expect(graphScaleMax('fps', [point(1, { presentedFps: 2 })])).toBe(50)
    expect(graphScaleMax('fps', [point(1, { presentedFps: 60, sourceFps: 61 })])).toBe(100)
    expect(graphScaleMax('drops', [point(1, { droppedFrames: 12 })])).toBe(20)
  })
})

describe('nearestPoint', () => {
  const points = [point(1_000), point(2_000), point(3_000), point(10_000)]

  it('finds the sample closest to a time', () => {
    expect(nearestPoint(points, 1_900)?.at).toBe(2_000)
    expect(nearestPoint(points, 2_400)?.at).toBe(2_000)
    expect(nearestPoint(points, 9_000)?.at).toBe(10_000)
  })
})
