'use client'

import { useMemo, useState } from 'react'
import { useFormatter, useTranslations } from 'next-intl'
import { floatingSurfaceClassName } from '@/components/ui/surface'
import { cn } from '@/lib/utils'
import { metricColors, secondLineDash, type Metric } from '@/shared/ui/metric-colors'
import {
  chartHeight,
  chartWidth,
  historyPaths,
  nearestPoint,
  positionOf,
  type HistoryValues,
  type HistoryWindow
} from './history-model'

export type HistoryLine = {
  /** Names the line in the tooltip and to assistive technology. */
  label: string
  values: HistoryValues
  /** What it measures, which decides its colour. */
  metric: Metric
  /** The second line of a pair, also where the first was never measured. */
  dashed?: boolean
}

/** A day and the part of a point that comes before it still read by the clock. */
const clockTimeSeconds = 90_000

/** A piece of a line, for the text beside it. The text keeps its own colour. */
export const LineKey = ({ metric, dashed = false }: { metric: Metric; dashed?: boolean }) => (
  <svg
    aria-hidden
    viewBox='0 0 13 4'
    className={cn('inline-block h-1 w-[13px] shrink-0', metricColors[metric])}
  >
    <line
      x1={0}
      x2={13}
      y1={2}
      y2={2}
      className='stroke-current'
      strokeWidth={2.5}
      strokeDasharray={dashed ? secondLineDash : undefined}
    />
  </svg>
)

/**
 * What was used over a stretch of time, on one scale. Hover, tap or the arrow keys read a point. Two lines at most,
 * and the second is dashed.
 */
export const HistoryChart = ({
  label,
  window,
  lines,
  max,
  min = 0,
  format
}: {
  label: string
  window: HistoryWindow
  lines: HistoryLine[]
  /** The top of the scale. */
  max: number
  /** The bottom of the scale, where zero means nothing, as with temperatures. */
  min?: number
  format: (value: number) => string
}) => {
  const t = useTranslations('sharedUi.usageHistory')
  const intl = useFormatter()
  const [active, setActive] = useState<number | null>(null)
  const paths = useMemo(
    () => lines.map(({ values }) => historyPaths(window, values, max, min)),
    [lines, max, min, window]
  )
  const { at, from, to } = window
  const last = at.length - 1
  // The points may have moved on since one was picked.
  const shown = active !== null && active <= last ? active : null
  const long = to - from > clockTimeSeconds
  const timeOf = (seconds: number) =>
    intl.dateTime(new Date(seconds * 1000), {
      ...(to - from > clockTimeSeconds / 2 ? { month: 'short', day: 'numeric' } : {}),
      hour: '2-digit',
      minute: '2-digit'
    })
  const tickOf = (seconds: number) =>
    intl.dateTime(
      new Date(seconds * 1000),
      long ? { month: 'short', day: 'numeric' } : { hour: '2-digit', minute: '2-digit' }
    )
  const valueAt = (line: HistoryLine, index: number) => {
    const value = line.values[index]
    return value === null || value === undefined ? '—' : format(value)
  }
  const describe = (index: number) =>
    [timeOf(at[index]), ...lines.map(line => `${line.label} ${valueAt(line, index)}`)].join(', ')
  const pointAt = (event: { clientX: number; currentTarget: HTMLElement }) => {
    const box = event.currentTarget.getBoundingClientRect()
    return box.width ? nearestPoint(window, (event.clientX - box.left) / box.width) : null
  }
  const position = shown === null ? 0 : positionOf(at[shown], window)

  return (
    <div className='grid min-w-0 grid-cols-[minmax(0,1fr)_3.25rem] gap-x-2 gap-y-1'>
      <div
        role='slider'
        tabIndex={last < 0 ? -1 : 0}
        aria-label={t('chartLabel', { name: label })}
        aria-disabled={last < 0 || undefined}
        aria-valuemin={0}
        aria-valuemax={Math.max(0, last)}
        aria-valuenow={shown ?? Math.max(0, last)}
        aria-valuetext={last < 0 ? t('empty') : describe(shown ?? last)}
        className='relative touch-pan-y rounded-xs outline-none focus-visible:ring-2 focus-visible:ring-ring'
        onPointerMove={event => {
          if (event.pointerType === 'mouse') setActive(pointAt(event))
        }}
        onPointerLeave={event => {
          if (event.pointerType === 'mouse') setActive(null)
        }}
        onClick={event => {
          const picked = pointAt(event)
          setActive(picked)
        }}
        onBlur={() => setActive(null)}
        onKeyDown={event => {
          const step = { ArrowLeft: -1, ArrowRight: 1, PageDown: -10, PageUp: 10, Home: -last, End: last }[event.key]
          if (event.key === 'Escape') setActive(null)
          else if (step !== undefined && last >= 0) {
            setActive(Math.min(Math.max((shown ?? last + (step < 0 ? 1 : 0)) + step, 0), last))
          } else return
          event.preventDefault()
        }}
      >
        <svg
          aria-hidden
          viewBox={`0 0 ${chartWidth} ${chartHeight}`}
          preserveAspectRatio='none'
          className='block h-18 w-full overflow-visible'
        >
          {[0.5, chartHeight / 2, chartHeight - 0.5].map(y => (
            <line
              key={y}
              x1={0}
              x2={chartWidth}
              y1={y}
              y2={y}
              className='stroke-surface-border/60'
              vectorEffect='non-scaling-stroke'
            />
          ))}
          {lines.map((line, index) => (
            <g
              key={line.label}
              className={metricColors[line.metric]}
            >
              {/* Two areas on top of each other would mix into a third colour. */}
              {lines.length === 1 ? (
                <path
                  d={paths[index].area}
                  className='fill-current opacity-10'
                />
              ) : null}
              <path
                data-testid='history-line'
                d={paths[index].line}
                fill='none'
                className='stroke-current'
                strokeWidth={1.75}
                strokeDasharray={line.dashed ? secondLineDash : undefined}
                strokeLinejoin='round'
                strokeLinecap={line.dashed ? 'butt' : 'round'}
                vectorEffect='non-scaling-stroke'
              />
            </g>
          ))}
        </svg>
        {shown === null ? null : (
          <>
            <span
              aria-hidden
              className='pointer-events-none absolute inset-y-0 w-px bg-foreground-muted/60'
              style={{ left: `${position * 100}%` }}
            />
            <div
              aria-hidden
              data-testid='history-tooltip'
              className={cn(
                'pointer-events-none absolute bottom-full z-10 mb-2 grid w-max max-w-60 gap-1 rounded-control p-2.5 text-xs',
                floatingSurfaceClassName
              )}
              style={{ left: `${position * 100}%`, translate: `${-Math.min(Math.max(position, 0.08), 0.92) * 100}% 0` }}
            >
              <span className='text-foreground-muted tabular-nums'>{timeOf(at[shown])}</span>
              {lines.map(line => (
                <span
                  key={line.label}
                  className='flex items-center gap-2'
                >
                  <LineKey
                    metric={line.metric}
                    dashed={line.dashed}
                  />
                  <span>{line.label}</span>
                  <span className='ml-auto pl-3 font-medium tabular-nums'>{valueAt(line, shown)}</span>
                </span>
              ))}
            </div>
          </>
        )}
      </div>
      {/* Beside the plot, where no line runs through it. */}
      <div
        aria-hidden
        className='flex flex-col justify-between text-2xs/3 whitespace-nowrap text-foreground-muted tabular-nums'
      >
        <span>{format(max)}</span>
        <span>{format(min)}</span>
      </div>
      <div
        aria-hidden
        className='flex justify-between text-2xs/3 text-foreground-muted tabular-nums'
      >
        <span>{tickOf(from)}</span>
        <span>{tickOf((from + to) / 2)}</span>
        <span>{t('now')}</span>
      </div>
    </div>
  )
}
