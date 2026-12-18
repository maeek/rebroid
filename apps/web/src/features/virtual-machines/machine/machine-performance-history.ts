import type { VirtualMachineStatsSample } from '@/shared/contracts/virtual-machines'

export type MachinePerformancePoint = {
  time: number
  /** Share of all virtual CPUs busy since the previous sample, 0 to 100. */
  cpuPercent: number
  /** Memory the guest uses; the hypervisor's resident memory when the guest reports none. */
  memoryBytes: number
  /** Memory the guest sees, for the chart's ceiling; null when unknown. */
  memoryTotalBytes: number | null
  diskReadBytesPerSecond: number
  diskWriteBytesPerSecond: number
  networkReceivedBytesPerSecond: number
  networkSentBytesPerSecond: number
}

export type MachinePerformanceHistory = {
  points: MachinePerformancePoint[]
  /** The last raw sample, kept to turn libvirt's cumulative counters into rates. */
  last: VirtualMachineStatsSample | null
}

export const emptyMachinePerformanceHistory: MachinePerformanceHistory = { points: [], last: null }

const sum = <T>(items: readonly T[], read: (item: T) => number | null) =>
  items.reduce((total, item) => total + (read(item) ?? 0), 0)

/** A rate from two cumulative readings; a counter that went backwards (a restart) counts as none. */
const rate = (current: number, previous: number, seconds: number) => Math.max(0, current - previous) / seconds

const clampPercent = (value: number) => Math.min(100, Math.max(0, value))

/**
 * Adds one sample. The first sample has nothing to compare with, so it records zero rates. Repeated or older samples
 * are ignored.
 */
export const appendMachinePerformanceSample = (
  history: MachinePerformanceHistory,
  sample: VirtualMachineStatsSample,
  limit: number
): MachinePerformanceHistory => {
  const previous = history.last
  if (previous && !(sample.sampledAtMs > previous.sampledAtMs)) return history
  const seconds = previous ? (sample.sampledAtMs - previous.sampledAtMs) / 1000 : 0
  const rateOf = (read: (item: VirtualMachineStatsSample) => number) =>
    previous ? rate(read(sample), read(previous), seconds) : 0
  const cpuPercent =
    previous && sample.cpuTimeNs !== null && previous.cpuTimeNs !== null
      ? clampPercent((rate(sample.cpuTimeNs, previous.cpuTimeNs, seconds) / 1e9 / Math.max(1, sample.vcpus ?? 1)) * 100)
      : 0
  const point: MachinePerformancePoint = {
    time: sample.sampledAtMs,
    cpuPercent,
    memoryBytes: sample.memory.usedBytes ?? sample.memory.residentBytes ?? 0,
    memoryTotalBytes: sample.memory.availableBytes ?? sample.memory.maximumBytes ?? sample.memory.currentBytes,
    diskReadBytesPerSecond: rateOf(item => sum(item.disks, disk => disk.readBytes)),
    diskWriteBytesPerSecond: rateOf(item => sum(item.disks, disk => disk.writeBytes)),
    networkReceivedBytesPerSecond: rateOf(item => sum(item.interfaces, nic => nic.receivedBytes)),
    networkSentBytesPerSecond: rateOf(item => sum(item.interfaces, nic => nic.sentBytes))
  }
  return { points: [...history.points, point].slice(-limit), last: sample }
}

export const summarizeMachinePerformance = (points: readonly MachinePerformancePoint[]) => {
  const peak = (read: (point: MachinePerformancePoint) => number) =>
    points.reduce((value, point) => Math.max(value, read(point)), 0)
  const first = points.at(0)
  const last = points.at(-1)
  return {
    cpuPeak: peak(point => point.cpuPercent),
    memoryPeak: peak(point => point.memoryBytes),
    diskReadPeak: peak(point => point.diskReadBytesPerSecond),
    diskWritePeak: peak(point => point.diskWriteBytesPerSecond),
    networkReceivedPeak: peak(point => point.networkReceivedBytesPerSecond),
    networkSentPeak: peak(point => point.networkSentBytesPerSecond),
    spanMs: first && last ? last.time - first.time : 0
  }
}
