import type { StartupPhase } from './startup-timings'

/** How strongly a phase is drawn: `slowest` is the single longest step, `heavy` and `moderate` follow its share. */
export type StartupPhaseEmphasis = 'slowest' | 'heavy' | 'moderate' | 'light' | 'wait'

export type StartupTimelineBar = StartupPhase & {
  lane: number
  /** Offsets from the timeline origin, in milliseconds. */
  offsetMs: number
  durationMs: number
  /** Share of `activeMs`, from 0 to 1. Waits have no share. */
  share: number
  emphasis: StartupPhaseEmphasis
  /** Position on the drawn axis, in percent. */
  left: number
  width: number
  /** The drawn width is shorter than the real duration. */
  compressed: boolean
}

type StartupTimelineTick = { offsetMs: number; left: number }

export type StartupTimeline = {
  /** The absolute time of the first phase start. */
  origin: number
  bars: StartupTimelineBar[]
  lanes: number
  ticks: StartupTimelineTick[]
  /** The time span covered by steps, without waits for the viewer. Shares are relative to it. */
  activeMs: number
  /** From the first phase start to the end of the last phase, waits included. */
  totalMs: number
  slowest?: StartupTimelineBar
}

/** A wait never takes more than this part of the drawn axis, so an idle viewer cannot squash the startup steps. */
const maxWaitShare = 0.15
/** Log writes add a few milliseconds between consecutive phases; such touching phases share a lane. */
const laneTolerance = (spanMs: number) => Math.max(50, spanMs * 0.005)
const tickSteps = [100, 200, 500, 1_000, 2_000, 5_000, 10_000, 15_000, 30_000, 60_000, 120_000, 300_000, 600_000]
/** Ticks closer than this, in percent of the axis, would overlap in a narrow panel. */
const minTickGap = 18

const emphasisFor = (phase: StartupPhase, share: number, rank: number): StartupPhaseEmphasis => {
  if (phase.kind === 'wait') return 'wait'
  if (rank === 0 && share > 0) return 'slowest'
  if (share >= 0.15) return 'heavy'
  if (share >= 0.05) return 'moderate'
  return 'light'
}

/** Places phases on a shared time axis: parallel phases take separate lanes and sequential phases share one. */
export const layoutStartupTimeline = (phases: StartupPhase[]): StartupTimeline | undefined => {
  if (phases.length === 0) return undefined
  const ordered = [...phases].sort((left, right) => left.start - right.start || right.end - left.end)
  const origin = ordered[0].start
  const end = Math.max(...ordered.map(phase => phase.end))
  const steps = ordered.filter(phase => phase.kind === 'step')
  const totalMs = end - origin

  // Draw each wait at most `maxWaitShare` of the axis; everything after it moves left by what was cut.
  const waits = ordered.filter(phase => phase.kind === 'wait' && phase.end > phase.start)
  const waitMs = waits.reduce((sum, phase) => sum + phase.end - phase.start, 0)
  const activeMs = Math.max(totalMs - waitMs, 0)
  const workMs = Math.max(activeMs, 1)
  const drawnWaitMs = (duration: number) => Math.min(duration, (workMs * maxWaitShare) / (1 - maxWaitShare))
  const project = (at: number) =>
    at -
    origin -
    waits.reduce((cut, wait) => {
      const covered = Math.min(Math.max(at - wait.start, 0), wait.end - wait.start)
      const duration = wait.end - wait.start
      return cut + covered * (1 - drawnWaitMs(duration) / duration)
    }, 0)
  const drawnTotal = Math.max(project(end), 1)
  const percent = (at: number) => (project(at) / drawnTotal) * 100

  const ranks = new Map(
    [...steps]
      .sort((left, right) => right.end - right.start - (left.end - left.start))
      .map((phase, rank) => [phase.id, rank])
  )
  const laneEnds: number[] = []
  const tolerance = laneTolerance(totalMs)
  const bars = ordered.map((phase): StartupTimelineBar => {
    let lane = laneEnds.findIndex(laneEnd => laneEnd <= phase.start + tolerance)
    if (lane < 0) lane = laneEnds.length
    laneEnds[lane] = phase.end
    const durationMs = phase.end - phase.start
    const share = phase.kind === 'step' && activeMs > 0 ? durationMs / activeMs : 0
    const left = percent(phase.start)
    return {
      ...phase,
      lane,
      offsetMs: phase.start - origin,
      durationMs,
      share,
      emphasis: emphasisFor(phase, share, ranks.get(phase.id) ?? -1),
      left,
      width: percent(phase.end) - left,
      compressed: phase.kind === 'wait' && drawnWaitMs(durationMs) < durationMs
    }
  })

  // Real time only maps evenly onto the axis before the first compressed wait, so ticks stop there.
  const firstCut = bars.find(bar => bar.compressed)
  const tickEnd = firstCut ? firstCut.offsetMs : totalMs
  const step = tickSteps.find(candidate => tickEnd / candidate <= 4) ?? tickSteps[tickSteps.length - 1]
  const ticks: StartupTimelineTick[] = []
  for (let offsetMs = step; offsetMs < tickEnd; offsetMs += step) {
    const left = percent(origin + offsetMs)
    const previous = ticks.at(-1)?.left ?? 0
    if (left - previous >= minTickGap && 100 - left >= minTickGap) ticks.push({ offsetMs, left })
  }

  return {
    origin,
    bars,
    lanes: laneEnds.length,
    ticks,
    activeMs,
    totalMs,
    slowest: bars.find(bar => bar.emphasis === 'slowest')
  }
}
