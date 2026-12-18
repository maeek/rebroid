import { describe, expect, it } from 'vitest'
import { appendHostResourceSample, emptyHostResourceHistory, hostMemoryUsedKib } from './host-resources-model'
import type { VirtualMachineHostResources } from '@/shared/contracts/virtual-machines'

const sample = (seconds: number, busyNs: number, idleNs: number): VirtualMachineHostResources => ({
  collectedAt: new Date(Date.UTC(2026, 11, 18, 10, 0, seconds)).toISOString(),
  cpuCount: 4,
  cpu: { userNs: busyNs, kernelNs: 0, idleNs, iowaitNs: 0 },
  memory: { totalKib: 1000, freeKib: 400, buffersKib: 100, cachedKib: 200 }
})

describe('host resource history', () => {
  it('uses the first sample as a baseline and then records the busy share of each interval', () => {
    const first = appendHostResourceSample(emptyHostResourceHistory, sample(0, 100, 900), 10)
    expect(first.points).toEqual([])
    const second = appendHostResourceSample(first, sample(5, 400, 1600), 10)
    expect(second.points).toHaveLength(1)
    expect(second.points[0]).toMatchObject({ cpuPercent: 30, memoryBytes: 300 * 1024, memoryTotalBytes: 1000 * 1024 })
  })

  it('ignores repeated samples and records nothing after a counter reset', () => {
    const base = appendHostResourceSample(emptyHostResourceHistory, sample(5, 400, 1600), 10)
    expect(appendHostResourceSample(base, sample(5, 500, 1700), 10)).toBe(base)
    expect(appendHostResourceSample(base, sample(10, 10, 20), 10).points).toEqual([])
  })

  it('keeps the newest points up to the limit', () => {
    let history = appendHostResourceSample(emptyHostResourceHistory, sample(0, 0, 0), 2)
    for (let step = 1; step <= 4; step += 1) {
      history = appendHostResourceSample(history, sample(step, step * 10, step * 90), 2)
    }
    expect(history.points).toHaveLength(2)
  })

  it('counts neither free memory nor buffers and cache as used', () => {
    expect(hostMemoryUsedKib(sample(0, 0, 0).memory)).toBe(300)
  })
})
