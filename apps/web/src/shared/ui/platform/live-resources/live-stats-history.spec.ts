import { describe, expect, it } from 'vitest'
import { appendLiveStatsSample, emptyLiveStatsHistory, summarizeLiveStats } from './live-stats-history'
import type { PlatformContainerStats } from '@/shared/contracts/platform'

const sample = (seconds: number, overrides: Partial<PlatformContainerStats> = {}): PlatformContainerStats => ({
  cpuUsagePercent: 10,
  memoryUsageBytes: 100,
  memoryLimitBytes: null,
  networkRxBytes: 0,
  networkTxBytes: 0,
  collectedAt: new Date(Date.UTC(2026, 0, 1, 0, 0, seconds)).toISOString(),
  ...overrides
})

describe('live container stats history', () => {
  it('turns cumulative network counters into rates and totals', () => {
    let history = appendLiveStatsSample(emptyLiveStatsHistory, sample(0, { networkRxBytes: 1000 }), 10)
    history = appendLiveStatsSample(history, sample(5, { networkRxBytes: 6000, networkTxBytes: 500 }), 10)
    expect(history.points.map(point => point.rxBytesPerSecond)).toEqual([null, 1000])
    expect(history.points[1].txBytesPerSecond).toBe(100)
    expect(history).toMatchObject({ rxBytes: 5000, txBytes: 500 })
  })

  it('ignores repeated samples, treats counter resets as idle and keeps the newest points', () => {
    let history = appendLiveStatsSample(emptyLiveStatsHistory, sample(0, { networkRxBytes: 1000 }), 2)
    expect(appendLiveStatsSample(history, sample(0), 2)).toBe(history)
    history = appendLiveStatsSample(history, sample(5, { networkRxBytes: 10 }), 2)
    expect(history.points[1].rxBytesPerSecond).toBe(0)
    history = appendLiveStatsSample(history, sample(10, { cpuUsagePercent: 30, memoryUsageBytes: 300 }), 2)
    expect(history.points).toHaveLength(2)
    expect(summarizeLiveStats(history.points)).toEqual({
      cpuAverage: 20,
      cpuPeak: 30,
      memoryPeak: 300,
      spanMs: 5000
    })
  })

  it('leaves a first reading without a baseline out of the average and the peak', () => {
    let history = appendLiveStatsSample(emptyLiveStatsHistory, sample(0, { cpuUsagePercent: 0 }), 10)
    expect(history.points[0].cpuPercent).toBeNull()
    expect(summarizeLiveStats(history.points)).toMatchObject({ cpuAverage: null, cpuPeak: null, memoryPeak: 100 })
    history = appendLiveStatsSample(history, sample(5, { cpuUsagePercent: 95.9 }), 10)
    expect(summarizeLiveStats(history.points)).toMatchObject({ cpuAverage: 95.9, cpuPeak: 95.9 })
    history = appendLiveStatsSample(history, sample(10, { cpuUsagePercent: 0 }), 10)
    expect(summarizeLiveStats(history.points)).toMatchObject({ cpuAverage: 95.9 / 2, cpuPeak: 95.9 })
  })
})
