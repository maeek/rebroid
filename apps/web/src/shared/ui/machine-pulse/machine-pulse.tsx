'use client'

import { useEffect, useRef, useState, useSyncExternalStore, type Ref } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { formatBytes } from '@/lib/format-bytes'
import { cn } from '@/lib/utils'
import { DataGridEmpty } from '@/shared/ui/data-grid/data-grid-cells'
import { metricColors } from '@/shared/ui/metric-colors'
import { emptyPulseHistory, pulseHistoryLength, type MachinePulseHistory } from './machine-pulse-history'
import { hostPulseKey, machinePulseStore, pulseKey } from './machine-pulse-store'

const pitch = 3
const barWidth = 2
const width = pitch * pulseHistoryLength
const height = 22
/** The lowest bar drawn, so an idle reading still shows as a bar. */
const minBar = 1.5

/** One observer for every chart on the page: rows report when they come within a little of the screen. */
let observer: IntersectionObserver | null = null
const visibility = new WeakMap<Element, (visible: boolean) => void>()
const observe = (element: Element, onChange: (visible: boolean) => void) => {
  // Without an observer nothing is known to be on screen, so nothing is read.
  if (typeof IntersectionObserver === 'undefined') return undefined
  observer ??= new IntersectionObserver(
    entries => {
      for (const entry of entries) visibility.get(entry.target)?.(entry.isIntersecting)
    },
    { rootMargin: '120px 0px' }
  )
  visibility.set(element, onChange)
  observer.observe(element)
  return () => {
    visibility.delete(element)
    observer?.unobserve(element)
  }
}

/** Whether the element is on screen, or within a little of it; always false while `enabled` is false. */
const useOnScreen = <T extends Element>(enabled: boolean) => {
  const ref = useRef<T>(null)
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    const element = ref.current
    if (!enabled || !element) return
    return observe(element, setVisible)
  }, [enabled])
  return { ref, visible: enabled && visible }
}

/** Reads a machine's or host's points while the element is on screen. */
const usePulse = (key: string, enabled: boolean) => {
  const { ref, visible } = useOnScreen<HTMLSpanElement>(enabled)
  useEffect(() => {
    if (!visible) return
    return machinePulseStore.watch(key)
  }, [visible, key])
  const subscribe = (listener: () => void) => machinePulseStore.subscribe(key, listener)
  const history = useSyncExternalStore(
    subscribe,
    () => machinePulseStore.get(key),
    // The server knows no points, so the first draw of the page has none either.
    () => emptyPulseHistory
  )
  const failing = useSyncExternalStore(
    subscribe,
    () => machinePulseStore.failing,
    () => false
  )
  return { ref, history, failing }
}

/** A bar with a rounded top, as one path segment. */
const bar = (x: number, value: number) => {
  const barHeight = Math.max(minBar, value * height)
  const top = height - barHeight
  const radius = Math.min(barWidth / 2, barHeight)
  return `M${x},${height}V${top + radius}Q${x},${top} ${x + radius},${top}H${x + barWidth - radius}Q${x + barWidth},${top} ${x + barWidth},${top + radius}V${height}Z`
}

/**
 * One bar per reading, newest at the right, in two paths whatever the number of bars: the older readings and the
 * newest, which is drawn brighter.
 */
const Bars = ({ values, className }: { values: readonly number[]; className: string }) => {
  const offset = pulseHistoryLength - values.length
  const older = values
    .slice(0, -1)
    .map((value, index) => bar((offset + index) * pitch, value))
    .join('')
  const newest = values.at(-1)
  return (
    <svg
      aria-hidden='true'
      viewBox={`0 0 ${width} ${height}`}
      className={cn('h-[1.375rem] w-[4.5rem] shrink-0', className)}
    >
      <rect
        y={height - 1}
        width={width}
        height={1}
        className='fill-foreground-muted/15'
      />
      {older ? (
        <path
          d={older}
          fill='currentColor'
          fillOpacity={0.55}
        />
      ) : null}
      {newest === undefined ? null : (
        <path
          d={bar((pulseHistoryLength - 1) * pitch, newest)}
          fill='currentColor'
        />
      )}
    </svg>
  )
}

/** A usage chart with its current figure. */
const PulseSpark = ({
  ref,
  values,
  figure,
  label,
  metric
}: {
  ref: Ref<HTMLSpanElement>
  values: readonly number[]
  figure: string | null
  /** The whole reading in words, for hover and screen readers. */
  label: string
  metric: 'cpu' | 'memory'
}) => (
  <span
    ref={ref}
    data-slot='machine-pulse'
    title={label}
    className='flex min-w-0 items-center gap-2'
  >
    <span className='sr-only'>{label}</span>
    <Bars
      values={values}
      className={metricColors[metric]}
    />
    <span
      aria-hidden='true'
      className='min-w-9 shrink-0 text-end text-xs whitespace-nowrap text-foreground-muted tabular-nums'
    >
      {figure ?? '—'}
    </span>
  </span>
)

const percent = (value: number) => `${Math.round(value * 100)}%`

const PulseCell = ({ storeKey, active, metric }: { storeKey: string; active: boolean; metric: 'cpu' | 'memory' }) => {
  const t = useTranslations('sharedUi.machinePulse')
  const locale = useLocale()
  const { ref, history, failing } = usePulse(storeKey, active)
  if (!active)
    return (
      <span ref={ref}>
        <DataGridEmpty />
      </span>
    )
  const waiting = failing ? t('unavailable') : t('waiting')
  const bytes = (value: number) => formatBytes(value, { precision: 'compact', locale })
  const { points, memoryUsedBytes: used, memoryTotalBytes: total }: MachinePulseHistory = history
  const latest = points.at(-1)
  if (metric === 'cpu')
    return (
      <PulseSpark
        ref={ref}
        metric='cpu'
        values={points.map(point => point.cpu)}
        figure={latest ? percent(latest.cpu) : null}
        label={latest ? t('cpu', { value: percent(latest.cpu) }) : waiting}
      />
    )
  return (
    <PulseSpark
      ref={ref}
      metric='memory'
      values={points.map(point => point.memory ?? 0)}
      figure={latest && used !== null ? bytes(used) : null}
      label={latest && used !== null && total ? t('memory', { used: bytes(used), total: bytes(total) }) : waiting}
    />
  )
}

/**
 * A running machine's CPU or memory over the last two minutes, one bar per five seconds, with the current figure. It
 * reads only while it is on screen, with every other visible chart in one request; a stopped machine shows a dash.
 */
export const MachinePulse = ({
  hostId,
  uuid,
  running,
  metric
}: {
  hostId: string
  uuid: string
  running: boolean
  metric: 'cpu' | 'memory'
}) => (
  <PulseCell
    storeKey={pulseKey(hostId, uuid)}
    active={running}
    metric={metric}
  />
)

/** A connected host's CPU or memory over the last two minutes, read with the machine charts on screen. */
export const HostPulse = ({
  hostId,
  connected,
  metric
}: {
  hostId: string
  connected: boolean
  metric: 'cpu' | 'memory'
}) => (
  <PulseCell
    storeKey={hostPulseKey(hostId)}
    active={connected}
    metric={metric}
  />
)
