import type { VirtualMachineStatsSample } from '@/shared/contracts/virtual-machines'

export type MachinePerformancePoint = {
  time: number
  /** Share of all virtual CPUs busy since the previous sample, 0 to 100. Null, as every rate, without one before it. */
  cpuPercent: number | null
  /** Memory the guest uses; the hypervisor's resident memory when the guest reports none. */
  memoryBytes: number | null
  /** Memory the guest sees, for the chart's ceiling; null when unknown. */
  memoryTotalBytes: number | null
  diskReadBytesPerSecond: number | null
  diskWriteBytesPerSecond: number | null
  networkReceivedBytesPerSecond: number | null
  networkSentBytesPerSecond: number | null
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
 * Adds one sample. The first sample has nothing to compare with, so it has no rates. Repeated or older samples are
 * ignored.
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
    previous ? rate(read(sample), read(previous), seconds) : null
  const cpuPercent =
    previous && sample.cpuTimeNs !== null && previous.cpuTimeNs !== null
      ? clampPercent((rate(sample.cpuTimeNs, previous.cpuTimeNs, seconds) / 1e9 / Math.max(1, sample.vcpus ?? 1)) * 100)
      : null
  const point: MachinePerformancePoint = {
    time: sample.sampledAtMs,
    cpuPercent,
    memoryBytes: sample.memory.usedBytes ?? sample.memory.residentBytes,
    memoryTotalBytes: sample.memory.availableBytes ?? sample.memory.maximumBytes ?? sample.memory.currentBytes,
    diskReadBytesPerSecond: rateOf(item => sum(item.disks, disk => disk.readBytes)),
    diskWriteBytesPerSecond: rateOf(item => sum(item.disks, disk => disk.writeBytes)),
    networkReceivedBytesPerSecond: rateOf(item => sum(item.interfaces, nic => nic.receivedBytes)),
    networkSentBytesPerSecond: rateOf(item => sum(item.interfaces, nic => nic.sentBytes))
  }
  return { points: [...history.points, point].slice(-limit), last: sample }
}
