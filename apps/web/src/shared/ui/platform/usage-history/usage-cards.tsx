'use client'

import type { ReactNode } from 'react'
import { useFormatter, useTranslations } from 'next-intl'
import { useFormatters } from '@/lib/use-formatters'
import { LiveResourceCard } from '@/shared/ui/platform/live-resources/live-resource-card'
import { HistoryChart, LineKey, type HistoryLine } from './history-chart'
import { isMeasured, niceCeiling, summaryOf, type HistoryValues, type HistoryWindow } from './history-model'
import type { Metric } from '@/shared/ui/metric-colors'

const noWindow: HistoryWindow = { at: [], from: 0, to: 1, bucketSeconds: 1 }

/** The window of an answer, in the seconds that its points use. */
export const historyWindowOf = (metrics?: {
  at: number[]
  from: string
  to: string
  bucketSeconds: number
}): HistoryWindow =>
  metrics
    ? {
        at: metrics.at,
        from: Date.parse(metrics.from) / 1000,
        to: Date.parse(metrics.to) / 1000,
        bucketSeconds: metrics.bucketSeconds
      }
    : noWindow

/** The ways a graph writes its values, in the language of the reader. */
export const useUsageFormats = () => {
  const intl = useFormatter()
  const format = useFormatters()
  return {
    percent: (value: number) => intl.number(value / 100, { style: 'percent', maximumFractionDigits: 1 }),
    bytes: (value: number) => format.bytes(value, { precision: 'compact' }),
    rate: (value: number) => `${format.bytes(Math.round(value), { precision: 'compact' })}/s`,
    load: (value: number) => intl.number(value, { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
    celsius: (value: number) => intl.number(value, { style: 'unit', unit: 'celsius', maximumFractionDigits: 0 })
  }
}

/** One value over time: what it is now in the corner, its average and peak below. */
export const UsageCard = ({
  label,
  metric,
  window,
  values,
  now,
  max,
  floor = 1,
  bytes = false,
  format,
  detail
}: {
  label: string
  metric: Metric
  window: HistoryWindow
  values: HistoryValues
  /** The newest value. The last one of the graph when it is left out. */
  now?: number | null
  /** The end of the scale. A round number above the peak when there is none. */
  max?: number | null
  /** The least a scale without an end reaches, so that noise does not look like load. */
  floor?: number
  bytes?: boolean
  format: (value: number) => string
  /** Added to the average and the peak. */
  detail?: ReactNode
}) => {
  const t = useTranslations('sharedUi.usageHistory')
  const summary = summaryOf(values)
  const current = now === undefined ? summary?.last : now
  return (
    <LiveResourceCard
      label={label}
      loading={false}
      value={current === null || current === undefined ? '—' : format(current)}
      detail={
        <>
          {summary ? t('summary', { average: format(summary.average), peak: format(summary.peak) }) : null}
          {summary && detail ? ' · ' : null}
          {detail}
        </>
      }
      chart={
        <HistoryChart
          label={label}
          window={window}
          lines={[{ label, values, metric }]}
          max={max || niceCeiling(Math.max(floor, summary?.peak ?? 0), bytes)}
          format={format}
        />
      }
    />
  )
}

export type PairedLine = { label: string; metric: Metric; values: HistoryValues; now?: number | null }

/** Two values of one kind on one scale, such as received and sent. A line that was never measured is left out. */
export const UsagePairCard = ({
  label,
  window,
  lines,
  floor = 1,
  min,
  bytes = false,
  format
}: {
  label: string
  window: HistoryWindow
  lines: [PairedLine, PairedLine]
  floor?: number
  /** The bottom of the scale. A lower value moves it to zero. */
  min?: number
  bytes?: boolean
  format: (value: number) => string
}) => {
  const t = useTranslations('sharedUi.usageHistory')
  // Before the filter: the dashes belong to the line, not to its place.
  const measured = lines
    .map((line, index) => ({ ...line, dashed: index === 1, summary: summaryOf(line.values) }))
    .filter(({ values, now }) => isMeasured(values) || (now ?? null) !== null)
  if (!measured.length) return null
  const peak = Math.max(floor, ...measured.map(({ summary }) => summary?.peak ?? 0))
  const isBelow = measured.some(({ values }) => values.some(value => value !== null && value < (min ?? 0)))
  return (
    <LiveResourceCard
      label={label}
      loading={false}
      value={
        <span className='inline-flex flex-wrap justify-end gap-x-3'>
          {measured.map(({ label: name, metric, dashed, now, summary }) => {
            const current = now === undefined ? summary?.last : now
            return (
              <span
                key={name}
                className='inline-flex items-center gap-1.5'
              >
                <LineKey
                  metric={metric}
                  dashed={dashed}
                />
                <span className='font-sans text-xs font-normal text-foreground-muted'>{name}</span>
                {current === null || current === undefined ? '—' : format(current)}
              </span>
            )
          })}
        </span>
      }
      detail={measured
        .filter(({ summary }) => summary)
        .map(({ label: name, summary }) => t('peakOf', { name, peak: format(summary!.peak) }))
        .join(' · ')}
      chart={
        <HistoryChart
          label={label}
          window={window}
          lines={measured satisfies HistoryLine[]}
          max={niceCeiling(peak, bytes)}
          min={isBelow ? 0 : min}
          format={format}
        />
      }
    />
  )
}
