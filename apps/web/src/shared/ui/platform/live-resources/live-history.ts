'use client'

import { useState } from 'react'
import { useUsageHistory } from '@/shared/ui/platform/usage-history/use-usage-history'
import { liveStatsHistoryLimit, liveStatsSampleIntervalMs } from './live-stats-history'
import type { HistoryWindow } from '@/shared/ui/platform/usage-history/history-model'

/** How much of the past a live graph shows. */
export const liveWindowMs = liveStatsHistoryLimit * liveStatsSampleIntervalMs

/** A stored measurement this close to a live one says the same again. */
const sameMomentMs = 2 * liveStatsSampleIntervalMs
/** A line without stored measurements breaks after two and a half times this, as when a phone slept. */
const shortestBucketSeconds = 30

type LivePoint = { time: number }

/**
 * The last minutes up to the newest point: the live samples, and what Rebroid stored for the time without any, which is
 * the time before the page was open or while it slept. `since` leaves out what somebody cleared.
 */
export const withStoredPoints = <Point extends LivePoint>(
  live: readonly Point[],
  stored: readonly Point[],
  since = 0
): Point[] => {
  const missing = stored.filter(({ time }) => !live.some(point => Math.abs(point.time - time) <= sameMomentMs))
  const points = [...missing, ...live].toSorted((left, right) => left.time - right.time)
  const from = (points.at(-1)?.time ?? 0) - liveWindowMs
  return points.filter(({ time }) => time >= from && time > since)
}

/** The newest measured value. A first live sample has no rates yet, and the one stored before it still holds. */
export const latestOf = <Point>(points: readonly Point[], read: (point: Point) => number | null) => {
  const point = points.findLast(candidate => read(candidate) !== null)
  return point ? read(point) : null
}

export const peakOf = <Point>(points: readonly Point[], read: (point: Point) => number | null) =>
  points.reduce<number | null>((peak, point) => {
    const value = read(point)
    return value === null ? peak : Math.max(peak ?? 0, value)
  }, null)

/** What a rate adds up to over the points. */
export const transferredOf = <Point extends LivePoint>(
  points: readonly Point[],
  read: (point: Point) => number | null
) =>
  points.reduce((total, point, index) => {
    const previous = points[index - 1]
    return previous ? total + ((read(point) ?? 0) * (point.time - previous.time)) / 1000 : total
  }, 0)

/** Where the measurements of the last hour are, and how one of them becomes a point of the live graph. */
type StoredHistory<Metrics, Point> = {
  path: string
  query?: Record<string, string>
  pointOf: (metrics: Metrics, index: number, time: number) => Point
}

/** The points of a live graph, which starts with what was measured before the page was open. */
export const useLiveHistory = <Metrics extends { at: number[]; bucketSeconds: number }, Point extends LivePoint>(
  live: readonly Point[],
  /** Null where nobody stores measurements, such as for a host over SSH, or the account may not read them. */
  stored: StoredHistory<Metrics, Point> | null,
  paused: boolean
) => {
  const [since, setSince] = useState(0)
  // The live graph works without them, so a failure stays unsaid. The stored ranges report it.
  const { data } = useUsageHistory<Metrics>(stored?.path ?? '', '1h', {
    query: stored?.query,
    enabled: stored !== null && !paused
  })
  const past = stored && data ? data.at.map((at, index) => stored.pointOf(data, index, at * 1000)) : []
  const points = withStoredPoints(live, past, since)
  const end = points.at(-1)?.time ?? 0
  const window: HistoryWindow = {
    at: points.map(({ time }) => time / 1000),
    from: (end - liveWindowMs) / 1000,
    to: end / 1000,
    bucketSeconds: Math.max(shortestBucketSeconds, data?.bucketSeconds ?? 0)
  }
  return { points, window, clear: () => setSince(end) }
}
