'use client'

import { useEffect, useEffectEvent, useRef } from 'react'
import { useFormatter, useTranslations } from 'next-intl'
import { cn } from '@/lib/utils'
import { drawStreamGraph, nearestPoint, type StreamGraphColors, type StreamGraphKind } from './stream-graph-drawing'
import { streamHistoryWindowMs, type StreamHistoryPoint } from './stream-health'
import type { StreamHistoryReader } from './stream-history'

const graphHeight = 64
const redrawIntervalMs = 1_000

/** Graph titles and legend entries are `viewer.streaming.graphs.<key>`. */
type GraphLabel =
  'frameRate' | 'presented' | 'source' | 'bitrate' | 'droppedFrames' | 'relay' | 'queue' | 'jitter' | 'network' | 'rtt'
type LegendEntry = { label: GraphLabel; secondary?: boolean }
type GraphRow = { kind: StreamGraphKind; title: GraphLabel; legend?: LegendEntry[] }

const graphRows = (transport: StreamHistoryPoint['transport'] | undefined): GraphRow[] => [
  { kind: 'fps', title: 'frameRate', legend: [{ label: 'presented' }, { label: 'source', secondary: true }] },
  { kind: 'bitrate', title: 'bitrate' },
  { kind: 'drops', title: 'droppedFrames' },
  transport === 'websocket'
    ? { kind: 'latency', title: 'relay', legend: [{ label: 'queue' }, { label: 'jitter', secondary: true }] }
    : { kind: 'latency', title: 'network', legend: [{ label: 'rtt' }, { label: 'jitter', secondary: true }] }
]

const LegendSwatch = ({ secondary }: { secondary?: boolean }) => (
  <span
    aria-hidden='true'
    className={cn(
      'inline-block w-3.5 border-t-2',
      secondary ? 'border-dashed border-foreground-muted' : 'border-solid border-primary'
    )}
  />
)

const readColors = (probe: HTMLElement): StreamGraphColors => {
  const read = (token: string) => {
    probe.style.color = `var(${token})`
    return getComputedStyle(probe).color
  }
  return {
    primary: read('--color-primary'),
    muted: read('--color-foreground-muted'),
    border: read('--color-surface-border'),
    warning: read('--color-warning'),
    danger: read('--color-danger'),
    font: getComputedStyle(probe).fontFamily
  }
}

/** A spoken summary of one sample for the history slider, in the active language. */
const useDescribeStreamPoint = () => {
  const t = useTranslations('viewer.streaming.graphs.point')
  const tStatus = useTranslations('viewer.streaming.status')
  const format = useFormatter()
  return (point: StreamHistoryPoint) => {
    const time = format.dateTime(point.at, { timeStyle: 'medium' })
    if (point.health === 'idle') return t('idle', { time })
    const parts = [
      point.presentedFps === undefined ? undefined : t('fps', { value: Math.round(point.presentedFps) }),
      point.bitrateMbps === undefined
        ? undefined
        : t('bitrate', {
            value: format.number(point.bitrateMbps, { minimumFractionDigits: 1, maximumFractionDigits: 1 })
          }),
      t('dropped', { count: point.droppedFrames })
    ]
    return t('summary', { time, health: tStatus(point.health), parts: parts.filter(Boolean).join(', ') })
  }
}

/**
 * Rolling five-minute graphs drawn on canvas. Drawing happens outside React: on each new sample, once a
 * second so the window keeps moving when samples stop, and on resize. React only renders on hover.
 */
export const StreamingGraphs = ({
  history,
  latestAt,
  transport,
  hoverAt,
  onHoverChange
}: {
  history: StreamHistoryReader
  /** Timestamp of the newest sample; a change redraws the graphs. */
  latestAt: number | undefined
  transport: StreamHistoryPoint['transport'] | undefined
  hoverAt: number | null
  onHoverChange: (at: number | null) => void
}) => {
  const t = useTranslations('viewer.streaming.graphs')
  const describeStreamPoint = useDescribeStreamPoint()
  const containerRef = useRef<HTMLDivElement>(null)
  const probeRef = useRef<HTMLSpanElement>(null)
  const canvasRefs = useRef(new Map<StreamGraphKind, HTMLCanvasElement>())
  const rows = graphRows(transport)

  const draw = useEffectEvent(() => {
    const probe = probeRef.current
    if (!probe) return
    const points = history.toArray()
    const now = Date.now()
    const ratio = window.devicePixelRatio || 1
    let colors: StreamGraphColors | undefined
    for (const [kind, canvas] of canvasRefs.current) {
      const width = canvas.clientWidth
      if (width === 0) continue
      const pixelWidth = Math.round(width * ratio)
      const pixelHeight = Math.round(graphHeight * ratio)
      if (canvas.width !== pixelWidth) canvas.width = pixelWidth
      if (canvas.height !== pixelHeight) canvas.height = pixelHeight
      const ctx = canvas.getContext('2d')
      if (!ctx) continue
      colors ??= readColors(probe)
      drawStreamGraph(ctx, { kind, points, now, width, height: graphHeight, ratio, colors, hoverAt })
    }
  })

  useEffect(() => {
    draw()
  }, [latestAt, hoverAt, transport])

  useEffect(() => {
    const timer = window.setInterval(() => draw(), redrawIntervalMs)
    const container = containerRef.current
    if (typeof ResizeObserver === 'undefined' || !container) return () => window.clearInterval(timer)
    const observer = new ResizeObserver(() => draw())
    observer.observe(container)
    return () => {
      window.clearInterval(timer)
      observer.disconnect()
    }
  }, [])

  const points = history.toArray()
  const hoverIndex = hoverAt === null ? -1 : points.findIndex(point => point.at === hoverAt)
  const valueIndex = hoverIndex === -1 ? points.length - 1 : hoverIndex
  const described = points[valueIndex]

  const hoverFromPointer = (clientX: number, now: number) => {
    const canvas = canvasRefs.current.values().next().value
    if (!canvas) return null
    const box = canvas.getBoundingClientRect()
    if (!box.width) return null
    const at = now - streamHistoryWindowMs * (1 - (clientX - box.left) / box.width)
    return nearestPoint(points, at)?.at ?? null
  }

  const step = (direction: -1 | 1) => {
    if (!points.length) return
    const index = hoverIndex === -1 ? points.length : hoverIndex
    const next = points[Math.min(Math.max(index + direction, 0), points.length - 1)]
    onHoverChange(next.at)
  }

  return (
    <div className='grid gap-2'>
      <span
        ref={probeRef}
        aria-hidden='true'
        className='hidden'
      />
      <div
        ref={containerRef}
        role='slider'
        tabIndex={0}
        aria-label={t('history')}
        aria-valuemin={0}
        aria-valuemax={Math.max(points.length - 1, 0)}
        aria-valuenow={Math.max(valueIndex, 0)}
        aria-valuetext={described ? describeStreamPoint(described) : t('noSamples')}
        className='grid touch-manipulation gap-3 rounded-control outline-none focus-visible:ring-2 focus-visible:ring-ring'
        onPointerDown={event => onHoverChange(hoverFromPointer(event.clientX, Date.now()))}
        onPointerMove={event => onHoverChange(hoverFromPointer(event.clientX, Date.now()))}
        onPointerLeave={event => {
          if (event.pointerType === 'mouse') onHoverChange(null)
        }}
        onBlur={() => onHoverChange(null)}
        onKeyDown={event => {
          if (event.key === 'ArrowLeft') step(-1)
          else if (event.key === 'ArrowRight') step(1)
          else if (event.key === 'Escape') onHoverChange(null)
          else return
          event.preventDefault()
        }}
      >
        {rows.map(row => (
          <div
            key={row.kind}
            className='grid gap-1'
          >
            <div className='flex items-center justify-between gap-3 text-xs'>
              <span className='font-medium text-foreground'>{t(row.title)}</span>
              {row.legend ? (
                <span className='flex items-center gap-3 text-foreground-muted'>
                  {row.legend.map(entry => (
                    <span
                      key={entry.label}
                      className='flex items-center gap-1.5'
                    >
                      <LegendSwatch secondary={entry.secondary} />
                      {t(entry.label)}
                    </span>
                  ))}
                </span>
              ) : null}
            </div>
            <canvas
              ref={canvas => {
                if (canvas) canvasRefs.current.set(row.kind, canvas)
                else canvasRefs.current.delete(row.kind)
              }}
              aria-hidden='true'
              className='block w-full'
              style={{ height: graphHeight }}
            />
          </div>
        ))}
      </div>
      <div className='flex justify-between text-xs text-foreground-muted tabular-nums'>
        <span>{t('windowStart')}</span>
        <span>{t('now')}</span>
      </div>
    </div>
  )
}
