import { useId, useState, type ReactNode } from 'react'
import { useFormatter, useTranslations } from 'next-intl'
import { Section } from '@/components/ui/section'
import { Skeleton } from '@/components/ui/skeleton'
import { floatingSurfaceClassName } from '@/components/ui/surface'
import { cn } from '@/lib/utils'
import type { HistorySample } from './docker-metrics-history'

const seriesColors = {
  read: 'bg-chart-1',
  mutation: 'bg-chart-2',
  long: 'bg-chart-4',
  queued: 'bg-warning',
  errors: 'bg-danger',
  timeouts: 'bg-warning',
  retries: 'bg-chart-1',
  slow: 'bg-foreground-muted'
}

type SeriesKey = keyof typeof seriesColors
type ChartTranslator = ReturnType<typeof useTranslations<'platformMetrics.chart'>>

const sampleTimeFormat = { hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' } as const

/** The sample's collection time, to the second, in the active language and time zone. */
const useSampleTime = () => {
  const format = useFormatter()
  return (sample: HistorySample) => format.dateTime(new Date(sample.collectedAt), sampleTimeFormat)
}
/** Slots in the strip; history keeps the last 60 samples, five minutes at the 5-second poll. */
const sampleSlots = 60

const sampleTotal = (sample: HistorySample, keys: SeriesKey[]) => keys.reduce((sum, key) => sum + (sample[key] ?? 0), 0)

/**
 * One stacked column per sample, newest on the right. Counts are small whole numbers that are
 * usually zero, so stacked columns show load and its mix where overlapping lines showed nothing.
 */
const describeSample = (time: string, sample: HistorySample, keys: SeriesKey[], t: ChartTranslator) =>
  t('sampleDescription', {
    time,
    values: keys
      .map(key => {
        const series = t(`series.${key}`)
        const value = sample[key]
        return value === undefined || value === null
          ? t('seriesUnknown', { series })
          : t('seriesValue', { series, value })
      })
      .join(', ')
  })

function SampleTooltip({
  sample,
  keys,
  position
}: {
  sample: HistorySample
  keys: SeriesKey[]
  /** Column centre as a share of the strip width, 0–1. */
  position: number
}) {
  const t = useTranslations('platformMetrics.chart')
  const sampleTime = useSampleTime()
  const total = sampleTotal(sample, keys)
  return (
    <div
      aria-hidden='true'
      data-testid='sample-tooltip'
      className={cn(
        'pointer-events-none absolute bottom-full z-10 mb-2 grid w-max min-w-40 gap-1.5 rounded-control p-2.5 text-xs',
        floatingSurfaceClassName
      )}
      style={{
        left: `${position * 100}%`,
        translate: `${-Math.min(Math.max(position, 0.1), 0.9) * 100}% 0`
      }}
    >
      <span className='font-medium tabular-nums'>{sampleTime(sample)}</span>
      <dl className='grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1'>
        {keys.map(key => (
          <div
            key={key}
            className={cn('col-span-3 grid grid-cols-subgrid items-center', !sample[key] && 'text-foreground-muted')}
          >
            <span
              aria-hidden='true'
              className={cn('size-2 rounded-full', seriesColors[key])}
            />
            <dt>{t(`series.${key}`)}</dt>
            <dd className='text-right tabular-nums'>{sample[key] ?? '—'}</dd>
          </div>
        ))}
        <div className='col-span-3 grid grid-cols-subgrid border-t border-surface-border pt-1 font-medium'>
          <span />
          <dt>{t('total')}</dt>
          <dd className='text-right tabular-nums'>{total}</dd>
        </div>
      </dl>
    </div>
  )
}

/**
 * One stacked column per sample, newest on the right. Counts are small whole numbers that are
 * usually zero, so stacked columns show load and its mix where overlapping lines showed nothing.
 * Hover, tap or arrow keys pick a sample for the tooltip.
 */
export function MetricsChart({
  title,
  description,
  data,
  keys,
  idleLabel,
  loading = false,
  intervalCounts = false
}: {
  title: string
  description: string
  data: HistorySample[]
  keys: SeriesKey[]
  idleLabel: string
  loading?: boolean
  intervalCounts?: boolean
}) {
  const t = useTranslations('platformMetrics.chart')
  const sampleTime = useSampleTime()
  const [activeAt, setActiveAt] = useState<string | null>(null)
  const summaryId = useId()
  const samples = (intervalCounts ? data.slice(1) : data).slice(-sampleSlots)
  const peak = Math.max(0, ...samples.map(sample => sampleTotal(sample, keys)))
  const scale = Math.max(4, peak)
  const latest = samples.at(-1)
  const idle = samples.length > 0 && peak === 0
  const minutes = Math.max(1, Math.round((samples.length * 5) / 60))
  const offset = sampleSlots - samples.length
  const activeIndex = samples.findIndex(sample => sample.collectedAt === activeAt)
  const active = activeIndex === -1 ? undefined : samples[activeIndex]
  /** The sample under the pointer, from its x position across the fixed slots. */
  const sampleAt = (event: { clientX: number; currentTarget: HTMLElement }) => {
    const box = event.currentTarget.getBoundingClientRect()
    if (!box.width) return undefined
    const slot = Math.floor(((event.clientX - box.left) / box.width) * sampleSlots)
    return samples[slot - offset]
  }
  const move = (step: number) => {
    const from = activeIndex === -1 ? samples.length : activeIndex
    const next = samples[Math.min(Math.max(from + step, 0), samples.length - 1)]
    if (next) setActiveAt(next.collectedAt)
  }
  let body: ReactNode
  if (loading) body = <Skeleton className='size-full' />
  else if (!samples.length) body = <p className='text-sm text-foreground-muted'>{t('collecting')}</p>
  else
    body = (
      <div className='grid h-full grid-cols-[minmax(0,1fr)_auto] grid-rows-[minmax(0,1fr)_auto] gap-x-2 gap-y-1'>
        <div
          role='slider'
          tabIndex={0}
          aria-label={title}
          aria-valuemin={0}
          aria-valuemax={samples.length - 1}
          aria-valuenow={activeIndex === -1 ? samples.length - 1 : activeIndex}
          aria-valuetext={(() => {
            const shown = active ?? samples.at(-1)!
            return describeSample(sampleTime(shown), shown, keys, t)
          })()}
          aria-describedby={summaryId}
          className='relative flex touch-manipulation items-end gap-px rounded-control border-b border-surface-border outline-none focus-visible:ring-2 focus-visible:ring-ring'
          onPointerMove={event => {
            if (event.pointerType === 'mouse') setActiveAt(sampleAt(event)?.collectedAt ?? null)
          }}
          onPointerLeave={event => {
            if (event.pointerType === 'mouse') setActiveAt(null)
          }}
          onClick={event => {
            const picked = sampleAt(event)?.collectedAt ?? null
            setActiveAt(current => (current === picked ? null : picked))
          }}
          onBlur={() => setActiveAt(null)}
          onKeyDown={event => {
            if (event.key === 'ArrowLeft') move(-1)
            else if (event.key === 'ArrowRight') move(1)
            else if (event.key === 'Escape') setActiveAt(null)
            else return
            event.preventDefault()
          }}
        >
          {Array.from({ length: offset }, (_, index) => (
            <span
              key={`empty-${index}`}
              className='flex-1'
            />
          ))}
          {samples.map(sample => {
            const selected = sample.collectedAt === activeAt
            return (
              <span
                key={sample.collectedAt}
                data-testid='sample-column'
                className={cn(
                  'flex h-full min-w-0 flex-1 flex-col-reverse rounded-t-[2px]',
                  selected ? 'bg-foreground/10' : 'pointer-fine:hover:bg-foreground/5'
                )}
              >
                {keys.map(key =>
                  sample[key] ? (
                    <span
                      key={key}
                      className={cn('w-full last:rounded-t-[2px]', seriesColors[key])}
                      style={{ height: `${((sample[key] ?? 0) / scale) * 100}%` }}
                    />
                  ) : null
                )}
              </span>
            )
          })}
          {idle && !active && (
            <span className='pointer-events-none absolute inset-0 grid place-items-center text-sm text-foreground-muted'>
              {idleLabel}
            </span>
          )}
          {active && (
            <SampleTooltip
              sample={active}
              keys={keys}
              position={(offset + activeIndex + 0.5) / sampleSlots}
            />
          )}
        </div>
        <span
          id={summaryId}
          className='sr-only'
        >
          {idle ? t('summaryIdle', { peak, minutes, idle: idleLabel.toLowerCase() }) : t('summary', { peak, minutes })}
        </span>
        <div className='flex flex-col justify-between text-2xs/3 text-foreground-muted tabular-nums'>
          <span>{scale}</span>
          <span>{0}</span>
        </div>
        <div className='flex justify-between text-2xs/3 text-foreground-muted'>
          <span>{t('minutesAgo', { minutes })}</span>
          <span>{t('now')}</span>
        </div>
      </div>
    )
  return (
    <Section
      title={title}
      description={description}
      surface='panel'
      className='min-w-0'
    >
      <div
        data-sample-bars
        className='h-40'
      >
        {body}
      </div>
      <ul className='flex flex-wrap gap-x-4 gap-y-1 text-xs text-foreground-muted'>
        {keys.map(key => (
          <li
            key={key}
            className='inline-flex items-center gap-1.5'
          >
            <span
              aria-hidden='true'
              className={cn('size-2 rounded-full', seriesColors[key])}
            />
            {t(`series.${key}`)}
            {latest && <span className='text-foreground tabular-nums'>{latest[key] ?? '—'}</span>}
          </li>
        ))}
      </ul>
    </Section>
  )
}
