import type { VirtualMachinePulse } from '@/shared/contracts/virtual-machines'

/** How many points a chart shows: two minutes at one every five seconds, as the orchestrator keeps them. */
export const pulseHistoryLength = 24
/** How long points stay worth drawing. */
const pulseWindowMs = pulseHistoryLength * 5_000

type MachinePulsePoint = {
  at: number
  /** Share of CPU busy over the interval before `at`, 0 to 1. */
  cpu: number
  /** Share of memory in use, 0 to 1; null when unknown. */
  memory: number | null
}

export type MachinePulseHistory = {
  points: readonly MachinePulsePoint[]
  memoryUsedBytes: number | null
  memoryTotalBytes: number | null
}

export const emptyPulseHistory: MachinePulseHistory = { points: [], memoryUsedBytes: null, memoryTotalBytes: null }

/**
 * Takes what the orchestrator sent: its stored points when they were asked for, else its newest point. A newest point
 * already drawn changes nothing; no point at all means the machine stopped or nobody sampled it lately.
 */
export const mergePulse = (history: MachinePulseHistory, pulse: VirtualMachinePulse): MachinePulseHistory => {
  if (pulse.history) {
    const { at, cpu, memory } = pulse.history
    return {
      points: at.map((time, index) => ({ at: time, cpu: cpu[index] ?? 0, memory: memory[index] ?? null })),
      memoryUsedBytes: pulse.memoryUsedBytes,
      memoryTotalBytes: pulse.memoryTotalBytes
    }
  }
  if (pulse.at === null || pulse.cpu === null) return history.points.length ? emptyPulseHistory : history
  const last = history.points.at(-1)
  if (last && pulse.at <= last.at) return history
  return {
    points: [...history.points, { at: pulse.at, cpu: pulse.cpu, memory: pulse.memory }].slice(-pulseHistoryLength),
    memoryUsedBytes: pulse.memoryUsedBytes,
    memoryTotalBytes: pulse.memoryTotalBytes
  }
}

/** The points still inside the window, for a history read back after a while. */
export const freshPulse = (history: MachinePulseHistory, now: number): MachinePulseHistory => {
  const points = history.points.filter(point => now - point.at <= pulseWindowMs)
  return points.length === history.points.length ? history : { ...history, points }
}
