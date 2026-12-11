import { streamHistoryWindowMs, type StreamHistoryPoint } from './stream-health'

export type StreamGraphKind = 'fps' | 'bitrate' | 'drops' | 'latency'

export type StreamGraphColors = {
  primary: string
  muted: string
  border: string
  warning: string
  danger: string
  font: string
}

type Series = { value: (point: StreamHistoryPoint) => number | undefined; secondary?: boolean }

/** Frame rate and bitrate are zero on an idle screen by design, so idle intervals break the line instead. */
const whileFramesFlow = (read: (point: StreamHistoryPoint) => number | undefined) => (point: StreamHistoryPoint) =>
  point.health === 'idle' ? undefined : read(point)

type GraphDefinition = { unit: string; floor: number; series: Series[]; bars?: (point: StreamHistoryPoint) => number }

const streamGraphDefinitions: Record<StreamGraphKind, GraphDefinition> = {
  fps: {
    unit: 'fps',
    floor: 30,
    series: [
      { value: whileFramesFlow(point => point.sourceFps), secondary: true },
      { value: whileFramesFlow(point => point.presentedFps) }
    ]
  },
  bitrate: { unit: 'Mbps', floor: 1, series: [{ value: whileFramesFlow(point => point.bitrateMbps) }] },
  drops: { unit: 'frames', floor: 5, series: [], bars: point => point.droppedFrames },
  latency: {
    unit: 'ms',
    floor: 20,
    series: [{ value: whileFramesFlow(point => point.jitterMs), secondary: true }, { value: point => point.latencyMs }]
  }
}

/** The smallest 1, 2 or 5 step at or above the value, so the scale label stays readable. */
export const niceCeiling = (value: number) => {
  if (!Number.isFinite(value) || value <= 0) return 1
  const magnitude = 10 ** Math.floor(Math.log10(value))
  const step = [1, 2, 5, 10].find(candidate => candidate * magnitude >= value) ?? 10
  return step * magnitude
}

export const graphScaleMax = (kind: StreamGraphKind, points: readonly StreamHistoryPoint[]) => {
  const definition = streamGraphDefinitions[kind]
  let peak = definition.floor
  for (const point of points) {
    for (const series of definition.series) peak = Math.max(peak, series.value(point) ?? 0)
    if (definition.bars) peak = Math.max(peak, definition.bars(point))
  }
  return niceCeiling(peak)
}

/** How long before its timestamp a sample's interval began. */
const intervalMs = (point: StreamHistoryPoint, previous: StreamHistoryPoint | undefined) =>
  !previous || point.afterGap ? 1_000 : Math.min(point.at - previous.at, 2_000)

const labelHeight = 14
const patternCache = new Map<string, CanvasPattern | null>()

const idlePattern = (ctx: CanvasRenderingContext2D, color: string, ratio: number) => {
  const key = `${color}:${ratio}`
  if (patternCache.has(key)) return patternCache.get(key) ?? null
  const size = Math.round(6 * ratio)
  const tile = document.createElement('canvas')
  tile.width = size
  tile.height = size
  const tileContext = tile.getContext('2d')
  let pattern: CanvasPattern | null = null
  if (tileContext) {
    tileContext.strokeStyle = color
    tileContext.globalAlpha = 0.45
    tileContext.lineWidth = ratio
    tileContext.beginPath()
    tileContext.moveTo(0, size)
    tileContext.lineTo(size, 0)
    tileContext.stroke()
    pattern = ctx.createPattern(tile, 'repeat')
  }
  patternCache.set(key, pattern)
  return pattern
}

export type StreamGraphDrawing = {
  kind: StreamGraphKind
  points: readonly StreamHistoryPoint[]
  now: number
  width: number
  height: number
  ratio: number
  colors: StreamGraphColors
  hoverAt: number | null
}

/** Draws one graph: idle and stalled intervals as background bands, then the series, then the hover line. */
export const drawStreamGraph = (ctx: CanvasRenderingContext2D, drawing: StreamGraphDrawing) => {
  const { kind, points, now, width, height, ratio, colors, hoverAt } = drawing
  const definition = streamGraphDefinitions[kind]
  const start = now - streamHistoryWindowMs
  const plotTop = labelHeight
  const plotHeight = height - plotTop - 1
  const max = graphScaleMax(kind, points)
  const x = (at: number) => ((at - start) / streamHistoryWindowMs) * width
  const y = (value: number) => plotTop + plotHeight - (Math.min(value, max) / max) * plotHeight

  ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
  ctx.clearRect(0, 0, width, height)

  // Bands: hatching for idle (nothing to show), a tint for stalled (something went wrong).
  const pattern = idlePattern(ctx, colors.muted, ratio)
  points.forEach((point, index) => {
    if (point.health !== 'idle' && point.health !== 'stalled') return
    const right = x(point.at)
    const left = x(point.at - intervalMs(point, points[index - 1]))
    if (right < 0) return
    if (point.health === 'idle') {
      if (!pattern) return
      ctx.fillStyle = pattern
      ctx.globalAlpha = 1
    } else {
      ctx.fillStyle = colors.danger
      ctx.globalAlpha = 0.18
    }
    ctx.fillRect(left, plotTop, Math.max(right - left, 1), plotHeight)
  })
  ctx.globalAlpha = 1

  // Recessive scale: baseline and top line.
  ctx.strokeStyle = colors.border
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.moveTo(0, plotTop + 0.5)
  ctx.lineTo(width, plotTop + 0.5)
  ctx.moveTo(0, plotTop + plotHeight + 0.5)
  ctx.lineTo(width, plotTop + plotHeight + 0.5)
  ctx.stroke()

  ctx.fillStyle = colors.muted
  ctx.font = `11px ${colors.font}`
  ctx.textBaseline = 'top'
  ctx.fillText(`${max} ${definition.unit}`, 0, 0)

  if (definition.bars) {
    const read = definition.bars
    ctx.fillStyle = colors.warning
    points.forEach(point => {
      const value = read(point)
      if (value <= 0 || point.at < start) return
      const barWidth = 2
      ctx.fillRect(x(point.at) - barWidth, y(value), barWidth, plotTop + plotHeight - y(value))
    })
  }

  for (const series of definition.series) {
    ctx.strokeStyle = series.secondary ? colors.muted : colors.primary
    ctx.fillStyle = ctx.strokeStyle
    ctx.lineWidth = series.secondary ? 1.25 : 2
    ctx.lineJoin = 'round'
    ctx.lineCap = 'round'
    ctx.setLineDash(series.secondary ? [4, 3] : [])
    ctx.beginPath()
    let segment: [number, number][] = []
    const flush = () => {
      // A lone sample between gaps has no neighbour to join, so it gets a dot.
      if (segment.length === 1) ctx.fillRect(segment[0][0] - 1, segment[0][1] - 1, 2, 2)
      segment = []
    }
    for (const point of points) {
      const value = series.value(point)
      if (value === undefined || point.afterGap) flush()
      if (value === undefined || point.at < start) continue
      const position: [number, number] = [x(point.at), y(value)]
      if (segment.length === 0) ctx.moveTo(...position)
      else ctx.lineTo(...position)
      segment.push(position)
    }
    flush()
    ctx.stroke()
  }
  ctx.setLineDash([])

  if (hoverAt !== null && hoverAt >= start) {
    ctx.strokeStyle = colors.muted
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.moveTo(Math.round(x(hoverAt)) + 0.5, plotTop)
    ctx.lineTo(Math.round(x(hoverAt)) + 0.5, plotTop + plotHeight)
    ctx.stroke()
  }
}

/** The sample nearest to a time, if one lies within a couple of sample intervals. */
export const nearestPoint = (points: readonly StreamHistoryPoint[], at: number) => {
  let low = 0
  let high = points.length - 1
  while (low < high) {
    const middle = (low + high) >> 1
    if (points[middle].at < at) low = middle + 1
    else high = middle
  }
  const candidates = [points[low - 1], points[low]].filter(Boolean)
  let best: StreamHistoryPoint | undefined
  for (const candidate of candidates) {
    if (!best || Math.abs(candidate.at - at) < Math.abs(best.at - at)) best = candidate
  }
  return best && Math.abs(best.at - at) <= 2_000 ? best : undefined
}
