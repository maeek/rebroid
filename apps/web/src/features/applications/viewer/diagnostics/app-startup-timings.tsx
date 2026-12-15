'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { MutationButton } from '@/components/ui/mutation-button'
import { Notice } from '@/components/ui/notice'
import { Section } from '@/components/ui/section'
import { Skeleton } from '@/components/ui/skeleton'
import { editorSectionClassName } from '@/components/ui/surface'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { readApplicationLogs } from '@/features/applications/viewer/logs/read-application-logs'
import { usePollingQuery } from '@/hooks/use-polling-query'
import { cn } from '@/lib/utils'
import { StateView } from '@/shared/ui/state-view'
import { layoutStartupTimeline } from './startup-timeline'
import { readStartupTimings, startupElapsed } from './startup-timings'
import type { StartupPhaseEmphasis, StartupTimeline, StartupTimelineBar } from './startup-timeline'
import type { StartupTimings } from './startup-timings'
import type { ViewerStartupDurations } from './use-startup-first-frame'
import type { AppDefinition } from '@/features/applications/domain/app-definition'
import type { ApplicationLog } from '@/shared/contracts/application'

export const AppStartupTimings = ({
  app,
  firstFrameAt,
  viewerStartup
}: {
  app: AppDefinition
  firstFrameAt?: number
  viewerStartup?: ViewerStartupDurations
}) => {
  const { data, error, isLoading, isValidating, mutate } = usePollingQuery<ApplicationLog>(
    ['applications', app.id, 'logs', 'orchestrator'],
    ({ signal }) => readApplicationLogs(app.id, 'orchestrator', 500, signal),
    { revalidateOnMount: false }
  )
  const observation = JSON.stringify([app.id, app.containerId, app.lifecycleStage, firstFrameAt])
  const previousObservation = useRef(observation)
  // Follow existing lifecycle updates, without a second polling timer.
  useEffect(() => {
    if (previousObservation.current === observation) return
    previousObservation.current = observation
    void mutate()
  }, [observation, mutate])
  const timings = useMemo(
    () => readStartupTimings(app, data?.output, firstFrameAt, viewerStartup),
    [app, data?.output, firstFrameAt, viewerStartup]
  )
  return (
    <AppStartupTimingsSection
      timings={timings}
      loading={isLoading}
      error={Boolean(error)}
      action={
        <MutationButton
          variant='ghost'
          size='sm'
          pending={isValidating}
          pendingLabel='Refreshing…'
          onClick={() => void mutate()}
        >
          Refresh timings
        </MutationButton>
      }
    />
  )
}

const emphasisClassName: Record<StartupPhaseEmphasis, string> = {
  slowest: 'bg-warning text-warning-foreground',
  heavy: 'bg-primary text-primary-foreground',
  moderate: 'bg-primary/60 text-foreground',
  light: 'bg-primary/35 text-foreground',
  wait: 'border border-dashed border-foreground-subtle/70 bg-transparent text-foreground-muted'
}

const formatShare = (share: number) => (share < 0.01 ? '<1%' : `${Math.round(share * 100)}%`)

const formatTick = (milliseconds: number) => {
  if (milliseconds < 1_000) return `${(milliseconds / 1000).toFixed(1)} s`
  if (milliseconds < 60_000) return `${Math.round(milliseconds / 1000)} s`
  const seconds = Math.round((milliseconds % 60_000) / 1000)
  return seconds === 0 ? `${Math.floor(milliseconds / 60_000)} min` : `${Math.floor(milliseconds / 60_000)}:${seconds}`
}

const waitNote = (bar: StartupTimelineBar) => {
  if (bar.kind !== 'wait') return undefined
  const note = bar.id === 'first-frame' ? 'Includes any wait before the viewer opened.' : 'Not startup work.'
  return bar.compressed ? `${note} Drawn shorter than its real length.` : note
}

const describeBar = (bar: StartupTimelineBar) =>
  [
    `${bar.label}: ${startupElapsed(bar.durationMs)}`,
    `from +${startupElapsed(bar.offsetMs)} to +${startupElapsed(bar.offsetMs + bar.durationMs)}`,
    bar.kind === 'step' ? `${formatShare(bar.share)} of startup` : undefined,
    bar.emphasis === 'slowest' ? 'slowest step' : undefined,
    waitNote(bar)
  ]
    .filter(Boolean)
    .join(', ')

const TimelineBar = ({
  bar,
  active,
  onActiveChange
}: {
  bar: StartupTimelineBar
  active: boolean
  onActiveChange: (id: string | undefined) => void
}) => {
  const duration = startupElapsed(bar.durationMs)
  const note = waitNote(bar)
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type='button'
          aria-label={describeBar(bar)}
          data-emphasis={bar.emphasis}
          className={cn(
            'absolute inset-y-0 min-w-[3px] cursor-default rounded-[0.3rem] p-0 text-left outline-none @container/bar',
            'focus-visible:ring-2 focus-visible:ring-ring',
            emphasisClassName[bar.emphasis],
            active && 'ring-2 ring-ring/60'
          )}
          style={{ left: `${bar.left}%`, width: `${bar.width}%` }}
          onMouseEnter={() => onActiveChange(bar.id)}
          onMouseLeave={() => onActiveChange(undefined)}
          onFocus={() => onActiveChange(bar.id)}
          onBlur={() => onActiveChange(undefined)}
        >
          <span
            aria-hidden
            className='flex h-full items-center gap-1 overflow-hidden px-1.5 text-[11px]/none'
          >
            <span className='hidden min-w-0 truncate @min-[8rem]/bar:inline'>{bar.label}</span>
            <span className='ml-auto hidden shrink-0 font-medium tabular-nums @min-[3rem]/bar:inline'>{duration}</span>
          </span>
        </button>
      </TooltipTrigger>
      <TooltipContent className='grid max-w-64 gap-0.5'>
        <span className='font-medium'>{bar.label}</span>
        <span className='tabular-nums'>
          {duration}
          {bar.kind === 'step' ? ` · ${formatShare(bar.share)} of startup` : null}
        </span>
        <span className='text-foreground-muted tabular-nums'>
          +{startupElapsed(bar.offsetMs)} → +{startupElapsed(bar.offsetMs + bar.durationMs)}
        </span>
        {note ? <span className='text-foreground-muted'>{note}</span> : null}
      </TooltipContent>
    </Tooltip>
  )
}

const TimelineChart = ({
  timeline,
  activeId,
  onActiveChange
}: {
  timeline: StartupTimeline
  activeId?: string
  onActiveChange: (id: string | undefined) => void
}) => (
  <div
    role='group'
    aria-label={`Startup timeline, ${startupElapsed(timeline.totalMs)}`}
    className='grid gap-1'
  >
    <div className='relative grid gap-1'>
      {timeline.ticks.map(tick => (
        <span
          key={tick.offsetMs}
          aria-hidden
          className='pointer-events-none absolute -inset-y-0.5 border-l border-surface-border'
          style={{ left: `${tick.left}%` }}
        />
      ))}
      {Array.from({ length: timeline.lanes }, (_, lane) => (
        <div
          key={lane}
          className='relative h-5'
        >
          {timeline.bars
            .filter(bar => bar.lane === lane)
            .map(bar => (
              <TimelineBar
                key={bar.id}
                bar={bar}
                active={activeId === bar.id}
                onActiveChange={onActiveChange}
              />
            ))}
        </div>
      ))}
    </div>
    <div
      aria-hidden
      className='relative h-3.5 text-[10px]/none text-foreground-subtle tabular-nums'
    >
      <span className='absolute left-0'>0</span>
      {timeline.ticks.map(tick => (
        <span
          key={tick.offsetMs}
          className='absolute -translate-x-1/2'
          style={{ left: `${tick.left}%` }}
        >
          {formatTick(tick.offsetMs)}
        </span>
      ))}
      <span className='absolute right-0'>{startupElapsed(timeline.totalMs)}</span>
    </div>
  </div>
)

const PhaseList = ({
  timeline,
  activeId,
  onActiveChange
}: {
  timeline: StartupTimeline
  activeId?: string
  onActiveChange: (id: string | undefined) => void
}) => (
  <ol
    aria-label='Startup phases'
    className='grid grid-cols-[auto_minmax(0,1fr)_auto_auto] gap-x-2 text-xs'
  >
    {timeline.bars.map(bar => (
      <li
        key={bar.id}
        className={cn(
          'col-span-4 grid grid-cols-subgrid items-center rounded-[0.3rem] px-1.5 py-0.5',
          activeId === bar.id && 'bg-control'
        )}
        onMouseEnter={() => onActiveChange(bar.id)}
        onMouseLeave={() => onActiveChange(undefined)}
      >
        <span
          aria-hidden
          className={cn('size-2 rounded-[0.15rem]', emphasisClassName[bar.emphasis])}
        />
        <span className={cn('truncate', bar.kind === 'wait' && 'text-foreground-muted')}>
          {bar.label}
          {bar.emphasis === 'slowest' ? <span className='sr-only'>, slowest step</span> : null}
        </span>
        <span className='text-foreground-subtle tabular-nums'>
          <span className='sr-only'>starts at </span>+{startupElapsed(bar.offsetMs)}
        </span>
        <span className={cn('text-right tabular-nums', bar.emphasis === 'slowest' && 'font-medium')}>
          {startupElapsed(bar.durationMs)}
        </span>
      </li>
    ))}
  </ol>
)

const TimelineSummary = ({ timings, timeline }: { timings: StartupTimings; timeline: StartupTimeline }) => {
  const ready = timings.readyAt === null ? null : timings.readyAt - timeline.origin
  const firstFrame = timings.firstFrameAt === null ? null : timings.firstFrameAt - timeline.origin
  const { slowest } = timeline
  return (
    <div className='grid gap-1'>
      <div className='flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1'>
        <p className='flex items-baseline gap-1.5'>
          <span className='text-2xl/none font-medium tracking-tight tabular-nums'>
            {startupElapsed(ready ?? timeline.activeMs)}
          </span>
          <span className='text-xs text-foreground-muted'>{ready === null ? 'recorded so far' : 'to ready'}</span>
        </p>
        {firstFrame === null ? null : (
          <p className='text-xs text-foreground-muted'>
            First frame <span className='font-medium text-foreground tabular-nums'>+{startupElapsed(firstFrame)}</span>
          </p>
        )}
      </div>
      {slowest ? (
        <p className='flex min-w-0 items-center gap-1.5 text-xs text-foreground-muted'>
          <span
            aria-hidden
            className={cn('size-2 shrink-0 rounded-[0.15rem]', emphasisClassName.slowest)}
          />
          <span className='min-w-0 truncate'>
            Slowest: <span className='font-medium text-foreground'>{slowest.label}</span>{' '}
            <span className='tabular-nums'>
              {startupElapsed(slowest.durationMs)} · {formatShare(slowest.share)}
            </span>
          </span>
        </p>
      ) : null}
    </div>
  )
}

const TimelineLoading = () => (
  <div className='grid gap-3'>
    <Skeleton className='h-6 w-24' />
    <div className='grid gap-1'>
      <Skeleton className='h-5 w-3/4' />
      <Skeleton className='ml-[20%] h-5 w-1/3' />
      <Skeleton className='ml-[70%] h-5 w-1/4' />
    </div>
  </div>
)

export const AppStartupTimingsSection = ({
  timings,
  loading = false,
  error = false,
  action
}: {
  timings?: StartupTimings
  loading?: boolean
  error?: boolean
  action?: React.ReactNode
}) => {
  const timeline = useMemo(() => layoutStartupTimeline(timings?.phases ?? []), [timings?.phases])
  const [activeId, setActiveId] = useState<string>()
  return (
    <Section
      title='Startup timings'
      surface='plain'
      headingSpacing='compact'
      className={editorSectionClassName}
      contentClassName='gap-3'
      actions={action}
      description='Startup phases on a shared time axis, from container start to the first frame. Overlapping bars ran in parallel.'
    >
      {error ? (
        <Notice
          tone='warning'
          title='Startup timings unavailable'
          description='Refresh to try reading lifecycle events again.'
        />
      ) : null}
      {loading ? <TimelineLoading /> : null}
      {!loading && timings && timeline ? (
        <>
          <TimelineSummary
            timings={timings}
            timeline={timeline}
          />
          <TimelineChart
            timeline={timeline}
            activeId={activeId}
            onActiveChange={setActiveId}
          />
          <PhaseList
            timeline={timeline}
            activeId={activeId}
            onActiveChange={setActiveId}
          />
        </>
      ) : null}
      {!loading && !timeline && !error ? (
        <StateView
          kind='empty'
          artwork='activity'
          title='No startup events recorded'
          description='No phases are available for this startup.'
        />
      ) : null}
    </Section>
  )
}
