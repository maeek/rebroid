import { describe, expect, it } from 'vitest'
import { classifyStreamActivity, counterDelta, createStreamHealthTracker } from './stream-health'
import { createStreamHistory } from './stream-history'
import type { ViewerStreamMetricsV4 } from '@rebroid/android-application-core/viewer-stream'

const quiet = { droppedFrames: 0, recoveries: 0 }

describe('classifyStreamActivity', () => {
  it('reads a static screen as idle, not as a failure', () => {
    expect(classifyStreamActivity({ ...quiet, sourceFps: 0, outputFps: 0 }).health).toBe('idle')
    expect(classifyStreamActivity({ ...quiet, sourceFps: 0.2, outputFps: 0.1 }).health).toBe('idle')
    // No source counter on this path: nothing reached the screen and nothing was lost.
    expect(classifyStreamActivity({ ...quiet, outputFps: 0 }).health).toBe('idle')
  })

  it('reads frames reaching the screen as live', () => {
    expect(classifyStreamActivity({ ...quiet, sourceFps: 60, outputFps: 59 }).health).toBe('live')
    expect(classifyStreamActivity({ ...quiet, outputFps: 30 }).health).toBe('live')
  })

  it('waits one sample before calling a source without output stalled', () => {
    const first = classifyStreamActivity({ ...quiet, sourceFps: 60, outputFps: 0 }, { health: 'idle', stallSamples: 0 })
    expect(first).toEqual({ health: 'idle', stallSamples: 1 })
    const second = classifyStreamActivity({ ...quiet, sourceFps: 60, outputFps: 0 }, first)
    expect(second).toEqual({ health: 'stalled', stallSamples: 2 })
    const recovered = classifyStreamActivity({ ...quiet, sourceFps: 60, outputFps: 58 }, second)
    expect(recovered).toEqual({ health: 'live', stallSamples: 0 })
  })

  it('treats output far below the source as not keeping up', () => {
    const behind = { ...quiet, sourceFps: 60, outputFps: 3 }
    expect(classifyStreamActivity(behind, classifyStreamActivity(behind)).health).toBe('stalled')
  })

  it('calls an interval with lost frames dropping and one with a recovery stalled', () => {
    expect(classifyStreamActivity({ sourceFps: 60, outputFps: 55, droppedFrames: 5, recoveries: 0 }).health).toBe(
      'dropping'
    )
    expect(classifyStreamActivity({ sourceFps: 0, outputFps: 0, droppedFrames: 0, recoveries: 1 }).health).toBe(
      'stalled'
    )
  })
})

describe('counterDelta', () => {
  it('measures growth and treats a smaller value or a new attempt as a restart', () => {
    expect(counterDelta(12, 10)).toBe(2)
    expect(counterDelta(3, 10)).toBe(3)
    expect(counterDelta(12, 10, true)).toBe(12)
    expect(counterDelta(12, undefined)).toBe(0)
    expect(counterDelta(undefined, 10)).toBe(0)
  })
})

const metrics = (patch: Partial<ViewerStreamMetricsV4>): ViewerStreamMetricsV4 => ({
  version: 4,
  transport: 'webrtc',
  renderer: 'webrtc-video',
  effectiveProfile: {
    transport: 'webrtc',
    codec: 'h264',
    maxSize: 0,
    maxFps: 60,
    bitrate: 8_000_000,
    iFrameInterval: 1,
    audio: false
  },
  sourceAttemptId: 'source-1',
  consumerAttemptId: 'consumer-1',
  collectedAt: 1_000,
  ...patch
})

describe('createStreamHealthTracker', () => {
  it('turns cumulative drop counters into per-interval drops across attempt restarts', () => {
    const track = createStreamHealthTracker()
    const base = { sourceFps: 60, presentedFps: 60 }
    expect(track(metrics({ ...base, relayDroppedFrames: 7, decodeDroppedFrames: 2 }))?.droppedFrames).toBe(0)
    expect(
      track(metrics({ ...base, collectedAt: 2_000, relayDroppedFrames: 7, decodeDroppedFrames: 2 }))
    ).toMatchObject({ droppedFrames: 0, health: 'live' })
    expect(
      track(metrics({ ...base, collectedAt: 3_000, relayDroppedFrames: 9, decodeDroppedFrames: 3 }))
    ).toMatchObject({ droppedFrames: 3, health: 'dropping' })
    // A new peer restarts the decode counter even though the new value is not smaller.
    expect(
      track(
        metrics({
          ...base,
          collectedAt: 4_000,
          consumerAttemptId: 'consumer-2',
          relayDroppedFrames: 9,
          decodeDroppedFrames: 4
        })
      )?.droppedFrames
    ).toBe(4)
  })

  it('marks idle samples, gaps and recoveries, and ignores out-of-order reports', () => {
    const track = createStreamHealthTracker()
    expect(track(metrics({ sourceFps: 0, presentedFps: 0, wireBitrateMbps: 0, reconnectCount: 0 }))).toMatchObject({
      health: 'idle',
      bitrateMbps: 0,
      afterGap: false
    })
    expect(track(metrics({ collectedAt: 500 }))).toBeUndefined()
    expect(track(metrics({ collectedAt: 9_000, sourceFps: 30, presentedFps: 30, reconnectCount: 0 }))).toMatchObject({
      health: 'live',
      afterGap: true
    })
    expect(track(metrics({ collectedAt: 10_000, sourceFps: 30, presentedFps: 30, reconnectCount: 1 }))?.health).toBe(
      'stalled'
    )
  })

  it('uses round-trip time on WebRTC and the relay queue on WebSocket', () => {
    const track = createStreamHealthTracker()
    expect(track(metrics({ roundTripTimeMs: 56, relayQueueDepthMs: 4 }))?.latencyMs).toBe(56)
    expect(
      track(metrics({ collectedAt: 2_000, transport: 'websocket', roundTripTimeMs: 56, relayQueueDepthMs: 4 }))
        ?.latencyMs
    ).toBe(4)
  })
})

describe('createStreamHistory', () => {
  it('keeps at most its capacity of classified samples', () => {
    const history = createStreamHistory(3)
    for (let second = 1; second <= 10; second += 1) {
      history.record(metrics({ collectedAt: second * 1_000, presentedFps: second }))
    }
    expect(history.points.size).toBe(3)
    expect(history.points.toArray().map(point => point.presentedFps)).toEqual([8, 9, 10])
  })
})
