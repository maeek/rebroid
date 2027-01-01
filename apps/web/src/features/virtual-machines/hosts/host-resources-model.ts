import type { VirtualMachineHostResources } from '@/shared/contracts/virtual-machines'

export type HostResourcePoint = {
  time: number
  /** Share of CPU time spent busy since the previous sample, 0 to 100. */
  cpuPercent: number | null
  memoryBytes: number | null
  memoryTotalBytes: number | null
}

export type HostResourceHistory = {
  points: HostResourcePoint[]
  /** The last raw sample, kept to turn libvirt's cumulative CPU counters into a load. */
  last: VirtualMachineHostResources | null
}

export const emptyHostResourceHistory: HostResourceHistory = { points: [], last: null }

const KIB = 1024

const cpuTotal = ({ userNs, kernelNs, idleNs, iowaitNs }: VirtualMachineHostResources['cpu']) =>
  userNs + kernelNs + idleNs + iowaitNs

/** Memory programs use: what is neither free nor reclaimable buffers and cache. */
const hostMemoryUsedKib = ({ totalKib, freeKib, buffersKib, cachedKib }: VirtualMachineHostResources['memory']) =>
  Math.max(0, totalKib - freeKib - buffersKib - cachedKib)

/**
 * Adds one sample. The first sample has nothing to compare the CPU counters with, so it only becomes the baseline.
 * Repeated or older samples are ignored, and a counter reset records no point.
 */
export const appendHostResourceSample = (
  history: HostResourceHistory,
  sample: VirtualMachineHostResources,
  limit: number
): HostResourceHistory => {
  const time = Date.parse(sample.collectedAt)
  if (Number.isNaN(time)) return history
  const previous = history.last
  if (!previous) return { points: [], last: sample }
  if (!(time > Date.parse(previous.collectedAt))) return history
  const total = cpuTotal(sample.cpu) - cpuTotal(previous.cpu)
  const idle = sample.cpu.idleNs - previous.cpu.idleNs
  if (total <= 0 || idle < 0) return { points: history.points, last: sample }
  const point: HostResourcePoint = {
    time,
    cpuPercent: Math.min(100, Math.max(0, ((total - idle) / total) * 100)),
    memoryBytes: hostMemoryUsedKib(sample.memory) * KIB,
    memoryTotalBytes: sample.memory.totalKib * KIB
  }
  return { points: [...history.points, point].slice(-limit), last: sample }
}
