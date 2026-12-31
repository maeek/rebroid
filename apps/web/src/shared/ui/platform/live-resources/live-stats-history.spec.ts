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
