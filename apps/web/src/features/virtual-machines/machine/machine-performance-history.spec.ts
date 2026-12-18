import { describe, expect, it } from 'vitest'
import {
  appendMachinePerformanceSample,
  emptyMachinePerformanceHistory,
  summarizeMachinePerformance
} from './machine-performance-history'
import type { VirtualMachineStatsSample } from '@/shared/contracts/virtual-machines'

const sample = (seconds: number, overrides: Partial<VirtualMachineStatsSample> = {}): VirtualMachineStatsSample => ({
  sampledAtMs: seconds * 1000,
  cpuTimeNs: 0,
  vcpus: 2,
  memory: { currentBytes: 1000, maximumBytes: 1000, availableBytes: 1000, usedBytes: 400, residentBytes: 500 },
  disks: [{ target: 'vda', readBytes: 0, writeBytes: 0, readRequests: 0, writeRequests: 0 }],
  interfaces: [{ target: 'vnet0', receivedBytes: 0, sentBytes: 0, receivedPackets: 0, sentPackets: 0 }],
  ...overrides
})

describe('machine performance history', () => {
  it('turns cumulative counters into rates and CPU time into a share of all virtual CPUs', () => {
    let history = appendMachinePerformanceSample(emptyMachinePerformanceHistory, sample(0), 10)
    history = appendMachinePerformanceSample(
      history,
      sample(5, {
        cpuTimeNs: 5e9,
        disks: [{ target: 'vda', readBytes: 5000, writeBytes: 1000, readRequests: 1, writeRequests: 1 }],
        interfaces: [{ target: 'vnet0', receivedBytes: 500, sentBytes: 250, receivedPackets: 1, sentPackets: 1 }]
      }),
      10
    )
    expect(history.points[0]).toMatchObject({ cpuPercent: 0, diskReadBytesPerSecond: 0 })
    expect(history.points[1]).toMatchObject({
      cpuPercent: 50,
      memoryBytes: 400,
      diskReadBytesPerSecond: 1000,
      diskWriteBytesPerSecond: 200,
      networkReceivedBytesPerSecond: 100,
      networkSentBytesPerSecond: 50
    })
  })

  it('ignores repeated samples, counts a restart as idle and keeps the newest points', () => {
    let history = appendMachinePerformanceSample(emptyMachinePerformanceHistory, sample(0, { cpuTimeNs: 9e9 }), 2)
    expect(appendMachinePerformanceSample(history, sample(0), 2)).toBe(history)
    history = appendMachinePerformanceSample(history, sample(5, { cpuTimeNs: 1e9 }), 2)
    expect(history.points[1].cpuPercent).toBe(0)
    history = appendMachinePerformanceSample(history, sample(10, { cpuTimeNs: 11e9 }), 2)
    expect(history.points).toHaveLength(2)
    expect(summarizeMachinePerformance(history.points)).toMatchObject({ cpuPeak: 100, memoryPeak: 400, spanMs: 5000 })
  })

  it('falls back to the host resident memory when the guest reports none', () => {
    const history = appendMachinePerformanceSample(
      emptyMachinePerformanceHistory,
      sample(0, {
        memory: { currentBytes: 1000, maximumBytes: 1000, availableBytes: null, usedBytes: null, residentBytes: 700 }
      }),
      10
    )
    expect(history.points[0].memoryBytes).toBe(700)
  })
})
