import type { PlatformContainerStats } from '@/shared/contracts/platform'

/** The orchestrator caches Docker stats for five seconds, so sampling faster only repeats a value. */
export const liveStatsSampleIntervalMs = 5_000
/** Ten minutes of samples. The history lives only in this page and is never stored. */
export const liveStatsHistoryLimit = 120

export type LiveStatsPoint = {
  time: number
  cpuPercent: number
  memoryBytes: number
  memoryLimitBytes: number | null
  rxBytesPerSecond: number
  txBytesPerSecond: number
}

export type LiveStatsHistory = {
  points: LiveStatsPoint[]
  /** The last raw sample, kept to turn Docker's cumulative network counters into rates. */
  last: PlatformContainerStats | null
  rxBytes: number
  txBytes: number
}

export const emptyLiveStatsHistory: LiveStatsHistory = { points: [], last: null, rxBytes: 0, txBytes: 0 }

const counterDelta = (current: number, previous: number) => Math.max(0, current - previous)

/** Adds one Docker sample. Repeated or older samples are ignored; a counter reset counts as no traffic. */
export const appendLiveStatsSample = (
  history: LiveStatsHistory,
  stats: PlatformContainerStats,
  limit: number
): LiveStatsHistory => {
  const time = Date.parse(stats.collectedAt)
  if (Number.isNaN(time)) return history
  const previous = history.last
  const previousTime = previous ? Date.parse(previous.collectedAt) : Number.NaN
  if (previous && !(time > previousTime)) return history

  const seconds = previous ? (time - previousTime) / 1000 : 0
  const rx = previous ? counterDelta(stats.networkRxBytes, previous.networkRxBytes) : 0
  const tx = previous ? counterDelta(stats.networkTxBytes, previous.networkTxBytes) : 0
  const point: LiveStatsPoint = {
    time,
    cpuPercent: Math.max(0, stats.cpuUsagePercent),
    memoryBytes: Math.max(0, stats.memoryUsageBytes),
    memoryLimitBytes: stats.memoryLimitBytes,
    rxBytesPerSecond: seconds > 0 ? rx / seconds : 0,
    txBytesPerSecond: seconds > 0 ? tx / seconds : 0
  }

  return {
    points: [...history.points, point].slice(-limit),
    last: stats,
    rxBytes: history.rxBytes + rx,
    txBytes: history.txBytes + tx
  }
}

export const summarizeLiveStats = (points: LiveStatsPoint[]) => {
  const cpu = points.map(point => point.cpuPercent)
  return {
    cpuAverage: cpu.length ? cpu.reduce((sum, value) => sum + value, 0) / cpu.length : 0,
    cpuPeak: Math.max(0, ...cpu),
    memoryPeak: Math.max(0, ...points.map(point => point.memoryBytes)),
    spanMs: points.length > 1 ? points[points.length - 1].time - points[0].time : 0
  }
}
