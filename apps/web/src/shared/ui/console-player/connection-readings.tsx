'use client'

import { useState } from 'react'
import { useFormatter, useTranslations } from 'next-intl'
import { useVisibilityAwareInterval } from '@/hooks/use-visibility-aware-interval'

/** One thing the connection does right now. Null while nobody knows it. */
export type ConnectionReading = {
  id: string
  label: string
  unit: string
  value: number | null
  /** Most digits after the decimal point. */
  digits?: number
}

const readEveryMs = 1_000
/** How many readings the trace keeps, one a second. */
const kept = 60

/** The course of the last minute, from its lowest edge at zero. The number above it says what it is now. */
const Trace = ({ values }: { values: readonly (number | null)[] }) => {
  const known = values.map(value => value ?? 0)
  const most = Math.max(...known, Number.EPSILON)
  const step = 100 / (kept - 1)
  const start = 100 - (known.length - 1) * step
  const points = known.map((value, index) => `${start + index * step},${100 - (value / most) * 92}`).join(' ')
  return (
    <svg
      aria-hidden
      viewBox='0 0 100 100'
      preserveAspectRatio='none'
      className='h-7 w-full overflow-visible'
    >
      <line
        x1='0'
        y1='100'
        x2='100'
        y2='100'
        className='stroke-surface-border'
        vectorEffect='non-scaling-stroke'
      />
      {known.length > 1 ? (
        <>
          <polygon
            points={`${start},100 ${points} 100,100`}
            className='fill-primary/12'
          />
          <polyline
            points={points}
            fill='none'
            className='stroke-primary'
            strokeWidth='1.5'
            strokeLinejoin='round'
            vectorEffect='non-scaling-stroke'
          />
        </>
      ) : null}
    </svg>
  )
}

/** What the connection carries, read once a second while it shows. `read` gives the same readings each time. */
export const ConnectionReadings = ({ read }: { read: () => readonly ConnectionReading[] }) => {
  const t = useTranslations('sharedUi.connectionReadings')
  const format = useFormatter()
  const [history, setHistory] = useState<readonly (readonly ConnectionReading[])[]>([])
  useVisibilityAwareInterval({
    immediate: true,
    intervalMs: readEveryMs,
    runOnFocus: false,
    task: () => {
      const next = read()
      setHistory(current => [...current.slice(1 - kept), next])
    }
  })
  const now = history.at(-1) ?? []

  return (
    <dl
      data-slot='connection-readings'
      className='grid grid-cols-[repeat(auto-fit,minmax(5rem,1fr))] gap-4'
    >
      {now.map(({ id, label, unit, value, digits = 0 }) => (
        <div
          key={id}
          className='flex min-w-0 flex-col gap-1'
        >
          <dt className='truncate text-xs text-foreground-muted'>{label}</dt>
          <dd className='flex flex-col gap-1.5'>
            <span className='flex items-baseline gap-1 whitespace-nowrap'>
              <span className='text-xl/6 font-medium tabular-nums'>
                {value === null ? t('unknown') : format.number(value, { maximumFractionDigits: digits })}
              </span>
              <span className='text-xs text-foreground-muted'>{unit}</span>
            </span>
            <Trace values={history.map(readings => readings.find(reading => reading.id === id)?.value ?? null)} />
          </dd>
        </div>
      ))}
    </dl>
  )
}
