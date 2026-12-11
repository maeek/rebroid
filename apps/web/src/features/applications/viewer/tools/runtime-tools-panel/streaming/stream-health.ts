import type { ViewerStreamMetricsV4 } from '@rebroid/android-application-core/viewer-stream'

/**
 * How a sample interval looked from the viewer:
 * - live: new frames reached the screen.
 * - idle: no new frames because nothing changed. The encoder sends frames only when the picture changes,
 *   so zero frame rate and bitrate are expected on a static screen.
 * - dropping: frames were lost on the way to the screen.
 * - stalled: the source kept producing frames that did not reach the screen, or the viewer had to recover.
 */
type StreamHealth = 'live' | 'idle' | 'dropping' | 'stalled'

/** Graph window. The ring buffer holds this at the 1 s sample rate, with headroom for timer jitter. */
export const streamHistoryWindowMs = 5 * 60_000
export const streamHistoryCapacity = 360
/** A longer pause between samples means the viewer stopped reporting; graphs break the line there. */
const streamSampleGapMs = 3_500
/** The panel calls a sample stale after this long without a newer one. */
export const streamSampleStaleMs = 5_000

const minMovingFps = 0.5
/** Share of the source frame rate below which presentation counts as not keeping up. */
const stalledOutputShare = 0.1
/** Consecutive behind samples before the interval counts as stalled; one can be the first frame's latency. */
const stallSampleThreshold = 2

export type StreamHistoryPoint = {
  at: number
  health: StreamHealth
  transport: ViewerStreamMetricsV4['transport']
  sourceFps?: number
  presentedFps?: number
  bitrateMbps?: number
  /** Frames dropped during this interval, across relay, decode and presentation. */
  droppedFrames: number
  /** WebRTC round-trip time, or the relay queue depth on WebSocket. */
  latencyMs?: number
  jitterMs?: number
  /** True when the viewer stopped reporting for a while before this sample. */
  afterGap: boolean
}

type StreamActivity = {
  sourceFps?: number
  outputFps?: number
  droppedFrames: number
  recoveries: number
}

type StreamClassification = { health: StreamHealth; stallSamples: number }

const isMoving = (fps: number | undefined) => fps !== undefined && fps >= minMovingFps

export const classifyStreamActivity = (
  activity: StreamActivity,
  previous: Partial<StreamClassification> = {}
): StreamClassification => {
  const { sourceFps, outputFps, droppedFrames, recoveries } = activity
  const sourceMoving = isMoving(sourceFps)
  const outputBehind =
    sourceMoving && outputFps !== undefined && outputFps < Math.max(minMovingFps, (sourceFps ?? 0) * stalledOutputShare)
  const stallSamples = outputBehind ? (previous.stallSamples ?? 0) + 1 : 0

  if (recoveries > 0 || stallSamples >= stallSampleThreshold) return { health: 'stalled', stallSamples }
  if (droppedFrames > 0) return { health: 'dropping', stallSamples }
  // The source just woke up and the first frames are still on their way: keep the previous reading.
  if (outputBehind) return { health: previous.health ?? 'live', stallSamples }
  if (!sourceMoving && !isMoving(outputFps)) return { health: 'idle', stallSamples }
  return { health: 'live', stallSamples }
}

const finite = (value: number | undefined) => (typeof value === 'number' && Number.isFinite(value) ? value : undefined)

/** Growth of a cumulative counter. A smaller value or a new attempt restarts the count from zero. */
export const counterDelta = (current: number | undefined, previous: number | undefined, restarted = false) => {
  const value = finite(current)
  if (value === undefined) return 0
  if (restarted) return Math.max(0, value)
  const before = finite(previous)
  if (before === undefined) return 0
  return value < before ? value : value - before
}

type TrackerState = StreamClassification & {
  at: number
  sourceAttemptId?: string
  consumerAttemptId?: string
  relayDropped?: number
  viewerDropped?: number
  recoveries?: number
}

const viewerDroppedFrames = (metrics: ViewerStreamMetricsV4) => {
  const decode = finite(metrics.decodeDroppedFrames)
  const present = finite(metrics.presentationDroppedFrames)
  return decode === undefined && present === undefined ? undefined : (decode ?? 0) + (present ?? 0)
}

const recoveryCount = (metrics: ViewerStreamMetricsV4) => {
  const reconnects = finite(metrics.reconnectCount)
  const resyncs = finite(metrics.resyncCount)
  return reconnects === undefined && resyncs === undefined ? undefined : (reconnects ?? 0) + (resyncs ?? 0)
}

/**
 * Turns each metrics report into a graph point. Counters in the reports are cumulative per attempt,
 * so the tracker keeps the previous totals. The first report only sets the baseline for counters.
 */
export const createStreamHealthTracker = () => {
  let previous: TrackerState | undefined

  return (metrics: ViewerStreamMetricsV4): StreamHistoryPoint | undefined => {
    const at = metrics.collectedAt
    if (!Number.isFinite(at) || (previous && at <= previous.at)) return undefined

    const relayDropped = finite(metrics.relayDroppedFrames)
    const viewerDropped = viewerDroppedFrames(metrics)
    const recoveries = recoveryCount(metrics)
    const sourceRestarted = previous !== undefined && previous.sourceAttemptId !== metrics.sourceAttemptId
    const consumerRestarted = previous !== undefined && previous.consumerAttemptId !== metrics.consumerAttemptId
    const droppedFrames = previous
      ? counterDelta(relayDropped, previous.relayDropped, sourceRestarted) +
        counterDelta(viewerDropped, previous.viewerDropped, consumerRestarted)
      : 0
    const sourceFps = finite(metrics.sourceFps)
    const presentedFps = finite(metrics.presentedFps ?? metrics.drawnFps ?? metrics.decodedFps)
    const classification = classifyStreamActivity(
      {
        sourceFps,
        outputFps: presentedFps,
        droppedFrames,
        recoveries: previous ? counterDelta(recoveries, previous.recoveries) : 0
      },
      previous
    )

    const point: StreamHistoryPoint = {
      at,
      health: classification.health,
      transport: metrics.transport,
      sourceFps,
      presentedFps,
      bitrateMbps: finite(metrics.wireBitrateMbps),
      droppedFrames,
      latencyMs: finite(metrics.transport === 'webrtc' ? metrics.roundTripTimeMs : metrics.relayQueueDepthMs),
      jitterMs: finite(metrics.networkInterArrivalJitterP95Ms),
      afterGap: previous !== undefined && at - previous.at > streamSampleGapMs
    }
    previous = {
      ...classification,
      at,
      sourceAttemptId: metrics.sourceAttemptId,
      consumerAttemptId: metrics.consumerAttemptId,
      relayDropped,
      viewerDropped,
      recoveries
    }
    return point
  }
}

export type StreamStatus = StreamHealth | 'waiting' | 'no-data'
