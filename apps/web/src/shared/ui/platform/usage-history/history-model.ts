export type HistoryValues = readonly (number | null)[]

export interface HistoryWindow {
  /** The start of each point, in seconds since 1970. */
  at: readonly number[]
  from: number
  to: number
  bucketSeconds: number
}

export const chartWidth = 240
export const chartHeight = 72

const plainSteps = [1, 2, 2.5, 5, 10]
/** Within one binary unit, so that a scale ends at "50 MB" and not at "47.68 MB". */
const byteSteps = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1024]

/** The next round number, for the top of a scale that has no natural end. */
export const niceCeiling = (value: number, bytes = false) => {
  if (value <= 0) return 1
  const base = bytes ? 1024 : 10
  const unit = base ** Math.floor(Math.log(value) / Math.log(base) + 1e-9)
  const steps = bytes ? byteSteps : plainSteps
  return (steps.find(step => step * unit >= value) ?? base) * unit
}

/** Where a point lies, 0 at the start of the window and 1 at its end. */
export const positionOf = (time: number, { from, to }: HistoryWindow) => Math.min(1, (time - from) / (to - from))

/** The runs of points without a hole between them. */
const runsOf = ({ at, bucketSeconds }: HistoryWindow, values: HistoryValues) => {
  const runs: { time: number; value: number }[][] = []
  let previous = Number.NEGATIVE_INFINITY
  at.forEach((time, index) => {
    const value = values[index]
    if (value === null || value === undefined) return
    // One missed measurement is not an outage.
    if (time - previous > bucketSeconds * 2.5) runs.push([])
    runs.at(-1)?.push({ time, value })
    previous = time
  })
  return runs
}

/** The line and the area under it. A time without measurements stays empty instead of being bridged. */
export const historyPaths = (window: HistoryWindow, values: HistoryValues, max: number, min = 0) => {
  const line: string[] = []
  const area: string[] = []
  for (const run of runsOf(window, values)) {
    const points = run.map(({ time, value }) => {
      const x = positionOf(time, window) * chartWidth
      const y = chartHeight - ((Math.min(Math.max(value, min), max) - min) / (max - min)) * (chartHeight - 2) - 1
      return `${x.toFixed(1)} ${y.toFixed(1)}`
    })
    const [first] = points
    // A point alone is a dot, which a line without length and with round ends draws.
    const stroke = points.length > 1 ? `M${points.join(' L')}` : `M${first} L${first}`
    line.push(stroke)
    if (points.length > 1)
      area.push(`${stroke} L${points.at(-1)!.split(' ')[0]} ${chartHeight} L${first.split(' ')[0]} ${chartHeight} Z`)
  }
  return { line: line.join(' '), area: area.join(' ') }
}

/** The index of the point nearest to a place in the chart, or null when nothing was measured around it. */
export const nearestPoint = (window: HistoryWindow, position: number) => {
  const time = window.from + position * (window.to - window.from)
  let nearest: number | null = null
  window.at.forEach((candidate, index) => {
    if (nearest === null || Math.abs(candidate - time) < Math.abs(window.at[nearest] - time)) nearest = index
  })
  if (nearest === null) return null
  const tolerance = Math.max(window.bucketSeconds * 2.5, (window.to - window.from) / 50)
  return Math.abs(window.at[nearest] - time) <= tolerance ? nearest : null
}

export const summaryOf = (values: HistoryValues) => {
  const measured = values.filter(value => value !== null)
  if (!measured.length) return null
  return {
    average: measured.reduce((sum, value) => sum + value, 0) / measured.length,
    peak: measured.reduce((peak, value) => Math.max(peak, value), 0),
    last: measured.at(-1)!
  }
}

export const isMeasured = (values: HistoryValues) => values.some(value => value !== null)
