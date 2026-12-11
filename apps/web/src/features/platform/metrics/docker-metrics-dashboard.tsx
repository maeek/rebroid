'use client'

import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { MutationButton } from '@/components/ui/mutation-button'
import { Notice } from '@/components/ui/notice'
import { Section } from '@/components/ui/section'
import { Skeleton } from '@/components/ui/skeleton'
import { StatusBadge } from '@/components/ui/status-badge'
import { floatingSurfaceClassName, Surface } from '@/components/ui/surface'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Visible } from '@/components/ui/visible'
import { usePollingQuery } from '@/hooks/use-polling-query'
import { useValueChange } from '@/hooks/use-value-change'
import { getBff } from '@/lib/http/bff'
import { cn } from '@/lib/utils'
import { DateTimeValue } from '@/shared/ui/date-time-value'
import { DetailFields } from '@/shared/ui/detail-fields'
import { appendDockerMetricsHistory, type HistorySample } from './docker-metrics-history'
import type { DockerMetricsSnapshot } from '@/shared/contracts/diagnostics'

const loadDockerMetrics = () => getBff<DockerMetricsSnapshot>('/api/bff/platform/docker-metrics')

export function DockerMetricsDashboard({
  refreshKey = 0,
  onRefreshComplete,
  limits
}: {
  refreshKey?: number
  onRefreshComplete?: (succeeded: boolean) => void
  limits?: ReactNode
} = {}) {
  const lastRefreshKey = useRef(refreshKey)
  const { data, error, isLoading, isValidating, mutate } = usePollingQuery<DockerMetricsSnapshot>(
    'orchestrator:docker-metrics',
    loadDockerMetrics,
    { intervalMs: 5000 }
  )
  const [history, setHistory] = useState<HistorySample[]>(() => (data ? appendDockerMetricsHistory([], data) : []))
  useValueChange([data], () => {
    if (data) setHistory(current => appendDockerMetricsHistory(current, data))
  })

  useEffect(() => {
    if (refreshKey !== lastRefreshKey.current) {
      lastRefreshKey.current = refreshKey
      void mutate({ throwOnError: true }).then(
        () => onRefreshComplete?.(true),
        () => onRefreshComplete?.(false)
      )
    }
  }, [mutate, onRefreshComplete, refreshKey])

  if (isLoading)
    return (
      <DockerMetricsContent
        data={null}
        history={history}
        loading
        limits={limits}
      />
    )
  const refreshNotice =
    error || !data ? (
      <Notice
        tone={data ? 'warning' : 'danger'}
        title={data ? 'Docker metrics could not be refreshed' : 'Docker metrics unavailable'}
        description={
          data ? 'Showing the last successful snapshot.' : 'The orchestrator metrics snapshot could not be loaded.'
        }
        actions={
          <MutationButton
            type='button'
            variant='ghost'
            pending={isValidating}
            pendingLabel='Retrying…'
            onClick={() => void mutate()}
          >
            Try again
          </MutationButton>
        }
      />
    ) : null

  return data ? (
    <div className='flex min-w-0 flex-col gap-4'>
      {refreshNotice}
      <DockerMetricsContent
        data={data}
        history={history}
        limits={limits}
      />
    </div>
  ) : (
    <div className='flex min-w-0 flex-col gap-4'>
      {refreshNotice}
      {limits}
    </div>
  )
}

type Snapshot = DockerMetricsSnapshot
type Operation = Snapshot['operations'][number]
type Outcome = Snapshot['events'][number]['outcome']

const classLabels: Record<Operation['class'], string> = { read: 'Read', mutation: 'Change', long: 'Long' }
const outcomeLabels: Record<Outcome, string> = { error: 'Error', timeout: 'Timeout', slow: 'Slow' }
const outcomeTones = { error: 'danger', timeout: 'warning', slow: 'neutral' } as const

const plural = (count: number, word: string) => `${count.toLocaleString()} ${word}${count === 1 ? '' : 's'}`

const formatDuration = (ms: number) => {
  if (ms < 1000) return `${Math.round(ms)} ms`
  if (ms < 60_000) return `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)} s`
  return `${Math.round(ms / 60_000)} min`
}

/** Plain-language problem summary for one operation, or undefined when it never misbehaved. */
const operationProblems = (operation: Operation) => {
  const parts = [
    operation.errors && plural(operation.errors, 'error'),
    operation.timeouts && plural(operation.timeouts, 'timeout'),
    operation.retries && (operation.retries === 1 ? '1 retry' : `${operation.retries.toLocaleString()} retries`),
    operation.slow && `${operation.slow.toLocaleString()} slow`
  ].filter(Boolean)
  return parts.length ? parts.join(' · ') : undefined
}

const operationCalls = (operation: Operation) => operation.success + operation.errors + operation.timeouts

const maxSlots = 32

/** One pill per allowed concurrent operation, filled while it runs; a plain bar past 32 slots. */
function SlotMeter({ used, limit }: { used: number; limit: number }) {
  const fill = used >= limit ? 'bg-warning' : 'bg-primary'
  if (limit > maxSlots)
    return (
      <div
        aria-hidden='true'
        className='h-2 overflow-hidden rounded-full bg-surface-band'
      >
        <div
          className={cn('h-full rounded-full', fill)}
          style={{ width: `${Math.min(used / limit, 1) * 100}%` }}
        />
      </div>
    )
  return (
    <div
      aria-hidden='true'
      className='flex h-5 gap-1'
    >
      {Array.from({ length: limit }, (_, index) => (
        <span
          key={index}
          className={cn(
            'w-1.5 shrink-0 rounded-full transition-colors duration-200 motion-reduce:transition-none',
            index < used ? fill : 'bg-foreground-muted/20'
          )}
        />
      ))}
    </div>
  )
}

/** One "right now" gauge: work in flight against its configured ceiling. */
function LoadGauge({
  label,
  value,
  limit,
  hint,
  loading,
  warn = false
}: {
  label: string
  value?: number
  limit?: number
  hint: string
  loading: boolean
  warn?: boolean
}) {
  return (
    <Surface
      level='panel'
      className={cn('grid min-w-0 content-start gap-1.5 p-3 sm:p-4', warn && 'ring-1 ring-warning/50 ring-inset')}
    >
      <span className='text-sm font-medium text-foreground-muted'>{label}</span>
      {loading || value === undefined ? (
        <Skeleton className='h-8 w-16' />
      ) : (
        <span className='text-2xl/8 font-medium tabular-nums'>
          {value.toLocaleString()}
          {limit !== undefined && (
            <span className='text-sm font-normal text-foreground-muted'> of {limit.toLocaleString()}</span>
          )}
        </span>
      )}
      {limit !== undefined && (
        <SlotMeter
          used={value ?? 0}
          limit={limit}
        />
      )}
      <span className='text-xs/5 text-foreground-muted'>{hint}</span>
    </Surface>
  )
}

function TotalsStrip({ data, loading }: { data: Snapshot | null; loading: boolean }) {
  const totals = data?.totals
  const cells = [
    { label: 'Completed', value: totals?.success, tone: undefined },
    { label: 'Errors', value: totals?.errors, tone: 'text-danger' },
    { label: 'Timeouts', value: totals?.timeouts, tone: 'text-warning' },
    { label: 'Retries', value: totals?.retries, tone: 'text-warning' },
    { label: 'Slow', value: totals?.slow, tone: 'text-warning' }
  ]
  return (
    <Surface
      level='panel'
      role='region'
      aria-label='Totals since the orchestrator started'
      className='grid min-w-0 gap-3 p-3 sm:p-4'
    >
      <h3 className='text-sm font-medium text-foreground-muted'>Since the orchestrator started</h3>
      <dl className='grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-5'>
        {cells.map(cell => (
          <div
            key={cell.label}
            className='grid min-w-0 gap-0.5 first:col-span-2 sm:first:col-span-1'
          >
            <dt className='text-xs text-foreground-muted'>{cell.label}</dt>
            <dd className={cn('text-xl/7 font-medium tabular-nums', cell.value ? cell.tone : 'text-foreground')}>
              {loading || cell.value === undefined ? <Skeleton className='h-7 w-12' /> : cell.value.toLocaleString()}
            </dd>
          </div>
        ))}
      </dl>
    </Surface>
  )
}

export const DockerMetricsContent = ({
  data,
  history,
  loading = false,
  limits
}: {
  data: DockerMetricsSnapshot | null
  history: HistorySample[]
  loading?: boolean
  /** The operation limits panel, shown beside the connection details. */
  limits?: ReactNode
}) => {
  const queued = data ? data.queued.read + data.queued.mutation + data.queued.long : undefined
  return (
    <section
      aria-label='Docker activity'
      className='flex w-full min-w-0 flex-col gap-4'
      aria-busy={loading}
    >
      {data ? (
        <p className='flex flex-wrap items-center gap-x-1 text-xs text-foreground-muted'>
          Updated{' '}
          <DateTimeValue
            value={data.collectedAt}
            compact
            showSeconds
          />
          <span aria-hidden='true'>·</span> refreshes every 5 seconds
        </p>
      ) : (
        <Skeleton className='h-4 w-48' />
      )}
      <div
        role='region'
        aria-label='Right now'
        className='grid min-w-0 grid-cols-2 gap-3 lg:grid-cols-4'
      >
        <LoadGauge
          label='Reads'
          value={data?.inFlight.read}
          limit={data?.limits.maxConcurrentReads}
          hint='In flight, of the concurrent limit'
          loading={loading}
        />
        <LoadGauge
          label='Long operations'
          value={data?.inFlight.long}
          limit={data?.limits.maxConcurrentLongOperations}
          hint='Image pulls, builds and similar'
          loading={loading}
        />
        <LoadGauge
          label='Changes'
          value={data?.inFlight.mutation}
          hint='Creates, starts, stops in flight'
          loading={loading}
        />
        <LoadGauge
          label='Queued'
          value={queued}
          hint={queued ? 'Waiting for a free slot' : 'Nothing waiting'}
          loading={loading}
          warn={Boolean(queued)}
        />
      </div>
      <TotalsStrip
        data={data}
        loading={loading}
      />
      <div className='grid grid-cols-1 gap-4 xl:grid-cols-2'>
        <MetricsChart
          loading={loading}
          title='Load'
          description='Docker calls in flight and waiting, sampled every 5 seconds.'
          data={history}
          keys={['read', 'mutation', 'long', 'queued']}
          idleLabel='Idle'
        />
        <MetricsChart
          loading={loading}
          title='Problems'
          description='Errors, timeouts, retries and slow calls in each 5-second sample.'
          data={history}
          keys={['errors', 'timeouts', 'retries', 'slow']}
          idleLabel='No problems'
          intervalCounts
        />
      </div>
      <RecentDockerOperations
        data={data}
        loading={loading}
      />
      <OperationsTable
        data={data}
        loading={loading}
      />
      <div className='grid min-w-0 grid-cols-1 gap-4 lg:grid-cols-2'>
        <Section
          surface='panel'
          title='Connection'
          description='How the orchestrator reaches Docker. Set by your deployment.'
        >
          <DetailFields
            loading={loading}
            fields={[
              { label: 'Transport', value: data?.transport },
              {
                label: 'Request timeout',
                value: data ? formatDuration(data.limits.remoteRequestTimeoutMs) : null
              },
              ...(loading || data?.transport === 'local-socket'
                ? [
                    {
                      label: 'Socket path',
                      value: data?.socketPath,
                      code: true,
                      fullWidth: true,
                      copyValue: data?.socketPath ?? undefined
                    }
                  ]
                : [])
            ]}
          />
        </Section>
        {limits}
      </div>
    </section>
  )
}

function OperationsTable({ data, loading }: { data: Snapshot | null; loading: boolean }) {
  const operations = [...(data?.operations ?? [])].sort((a, b) => operationCalls(b) - operationCalls(a))
  return (
    <Section
      surface='panel'
      title='Operations'
      description='Every Docker call the orchestrator made, busiest first.'
      headingSpacing='default'
      contentClassName='gap-4'
    >
      {!loading && operations.length === 0 ? (
        <p className='text-sm text-foreground-muted'>No Docker operations recorded yet.</p>
      ) : (
        <div className='overflow-x-auto'>
          <Table>
            <TableHeader className='bg-surface-band/55'>
              <TableRow className='hover:bg-transparent'>
                <TableHead>Operation</TableHead>
                <TableHead className='text-right'>Calls</TableHead>
                <TableHead className='text-right'>Average</TableHead>
                <TableHead className='text-right'>Max</TableHead>
                <TableHead>Problems</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading ? (
                <MetricsTableSkeleton columns={5} />
              ) : (
                operations.map(operation => {
                  const problems = operationProblems(operation)
                  return (
                    <TableRow key={`${operation.class}:${operation.operation}`}>
                      <TableCell>
                        <span className='font-mono text-sm'>{operation.operation}</span>
                        <span className='ms-2 text-xs text-foreground-muted'>{classLabels[operation.class]}</span>
                      </TableCell>
                      <TableCell className='text-right whitespace-nowrap tabular-nums'>
                        {operationCalls(operation).toLocaleString()}
                      </TableCell>
                      <TableCell className='text-right whitespace-nowrap tabular-nums'>
                        {formatDuration(operation.averageDurationMs)}
                      </TableCell>
                      <TableCell className='text-right whitespace-nowrap tabular-nums'>
                        {formatDuration(operation.maxDurationMs)}
                      </TableCell>
                      <TableCell className={cn('min-w-40', problems ? 'text-warning' : 'text-foreground-muted')}>
                        {problems ?? 'None'}
                      </TableCell>
                    </TableRow>
                  )
                })
              )}
            </TableBody>
          </Table>
        </div>
      )}
    </Section>
  )
}

const RecentDockerOperations = ({ data, loading }: { data: DockerMetricsSnapshot | null; loading: boolean }) => (
  <Section
    surface='panel'
    title='Recent problems'
    description='Failed, timed-out and slow Docker calls, newest first.'
    headingSpacing='default'
    contentClassName='gap-4'
  >
    <Visible when={!loading && data?.events.length === 0}>
      <p className='text-sm text-foreground-muted'>No slow or failed Docker operations recorded.</p>
    </Visible>
    <Visible when={loading || (data?.events.length ?? 0) > 0}>
      <div className='max-h-96 overflow-auto'>
        <Table>
          <TableHeader className='bg-surface-band/55'>
            <TableRow className='hover:bg-transparent'>
              <TableHead>Time</TableHead>
              <TableHead>Operation</TableHead>
              <TableHead>Outcome</TableHead>
              <TableHead className='text-right'>Duration</TableHead>
              <TableHead>Error</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading ? (
              <MetricsTableSkeleton columns={5} />
            ) : (
              [...(data?.events ?? [])].reverse().map((event, index) => (
                <TableRow key={`${event.timestamp}:${event.operation}:${index}`}>
                  <TableCell className='whitespace-nowrap tabular-nums'>
                    <DateTimeValue
                      value={event.timestamp}
                      compact
                      showSeconds
                    />
                  </TableCell>
                  <TableCell>
                    <span className='font-mono text-sm'>{event.operation}</span>
                    <span className='ms-2 text-xs text-foreground-muted'>{classLabels[event.class]}</span>
                  </TableCell>
                  <TableCell>
                    <StatusBadge tone={outcomeTones[event.outcome]}>{outcomeLabels[event.outcome]}</StatusBadge>
                  </TableCell>
                  <TableCell className='text-right whitespace-nowrap tabular-nums'>
                    {formatDuration(event.durationMs)}
                  </TableCell>
                  <TableCell className='min-w-48 [overflow-wrap:anywhere]'>{event.error ?? '—'}</TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>
    </Visible>
  </Section>
)

const chartSeries = {
  read: { label: 'Reads', color: 'bg-chart-1' },
  mutation: { label: 'Changes', color: 'bg-chart-2' },
  long: { label: 'Long operations', color: 'bg-chart-4' },
  queued: { label: 'Queued', color: 'bg-warning' },
  errors: { label: 'Errors', color: 'bg-danger' },
  timeouts: { label: 'Timeouts', color: 'bg-warning' },
  retries: { label: 'Retries', color: 'bg-chart-1' },
  slow: { label: 'Slow', color: 'bg-foreground-muted' }
}

type SeriesKey = keyof typeof chartSeries
/** Slots in the strip; history keeps the last 60 samples, five minutes at the 5-second poll. */
const sampleSlots = 60

const sampleTotal = (sample: HistorySample, keys: SeriesKey[]) => keys.reduce((sum, key) => sum + (sample[key] ?? 0), 0)

/**
 * One stacked column per sample, newest on the right. Counts are small whole numbers that are
 * usually zero, so stacked columns show load and its mix where overlapping lines showed nothing.
 */
const describeSample = (sample: HistorySample, keys: SeriesKey[]) =>
  `${sample.timestamp}: ${keys.map(key => `${chartSeries[key].label} ${sample[key] ?? 'unknown'}`).join(', ')}`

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
      <span className='font-medium tabular-nums'>{sample.timestamp}</span>
      <dl className='grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1'>
        {keys.map(key => (
          <div
            key={key}
            className={cn('col-span-3 grid grid-cols-subgrid items-center', !sample[key] && 'text-foreground-muted')}
          >
            <span
              aria-hidden='true'
              className={cn('size-2 rounded-full', chartSeries[key].color)}
            />
            <dt>{chartSeries[key].label}</dt>
            <dd className='text-right tabular-nums'>{sample[key] ?? '—'}</dd>
          </div>
        ))}
        <div className='col-span-3 grid grid-cols-subgrid border-t border-surface-border pt-1 font-medium'>
          <span />
          <dt>Total</dt>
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
function MetricsChart({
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
  else if (!samples.length) body = <p className='text-sm text-foreground-muted'>Collecting samples…</p>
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
          aria-valuetext={describeSample(active ?? samples.at(-1)!, keys)}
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
                      className={cn('w-full last:rounded-t-[2px]', chartSeries[key].color)}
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
          {`Peak ${peak} over the last ${minutes} minutes${idle ? `, ${idleLabel.toLowerCase()}` : ''}.`}
        </span>
        <div className='flex flex-col justify-between text-[0.6875rem]/3 text-foreground-muted tabular-nums'>
          <span>{scale}</span>
          <span>0</span>
        </div>
        <div className='flex justify-between text-[0.6875rem]/3 text-foreground-muted'>
          <span>{minutes} min ago</span>
          <span>now</span>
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
              className={cn('size-2 rounded-full', chartSeries[key].color)}
            />
            {chartSeries[key].label}
            {latest && <span className='text-foreground tabular-nums'>{latest[key] ?? '—'}</span>}
          </li>
        ))}
      </ul>
    </Section>
  )
}

const MetricsTableSkeleton = ({ columns }: { columns: number }) => (
  <>
    {Array.from({ length: 4 }, (_, row) => (
      <TableRow key={row}>
        {Array.from({ length: columns }, (_cell, column) => (
          <TableCell key={column}>
            <Skeleton className='h-4 w-20 max-w-full' />
          </TableCell>
        ))}
      </TableRow>
    ))}
  </>
)
