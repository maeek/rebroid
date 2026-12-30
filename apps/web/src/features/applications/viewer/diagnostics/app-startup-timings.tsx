'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { Notice } from '@/components/ui/notice'
import { Section } from '@/components/ui/section'
import { Skeleton } from '@/components/ui/skeleton'
import { editorSectionClassName } from '@/components/ui/surface'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { readApplicationLogs } from '@/features/applications/viewer/logs/read-application-logs'
import { usePollingQuery } from '@/hooks/use-polling-query'
import { useRefreshAction } from '@/hooks/use-refresh-action'
import { cn } from '@/lib/utils'
import { PlatformPageRefreshButton } from '@/shared/ui/actions/platform-page-refresh-button'
import { StateView } from '@/shared/ui/state-view'
import { layoutStartupTimeline } from './startup-timeline'
import { formatStartupShare, formatStartupTick, readStartupTimings, startupElapsed } from './startup-timings'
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
  const { refreshing, refresh, refreshResult } = useRefreshAction(() =>
    mutate({ throwOnError: true }).then(
      () => true,
      () => false
    )
  )
  const t = useTranslations('viewer.diagnostics.startup')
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
        <PlatformPageRefreshButton
          label={t('refresh')}
          isRefreshing={refreshing || isValidating}
          refreshResult={refreshResult}
          onRefresh={() => void refresh()}
        />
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

/** The startup copy and number formats in the active language. */
const useStartupText = () => {
  const t = useTranslations('viewer.diagnostics.startup')
  const locale = useLocale()
  const elapsed = (milliseconds: number) => startupElapsed(milliseconds, locale)
  const share = (value: number) => formatStartupShare(value, locale)
  const phaseLabel = (id: string) => {
    const key = `phases.${id}` as 'phases.boot'
    return t.has(key) ? t(key) : id
  }
  const waitNote = (bar: StartupTimelineBar) => {
    if (bar.kind !== 'wait') return undefined
    const note = bar.id === 'first-frame' ? t('waitIncludesViewer') : t('waitNotWork')
    return bar.compressed ? t('waitCompressed', { note }) : note
  }
  const describeBar = (bar: StartupTimelineBar) =>
    [
      t('barDuration', { label: phaseLabel(bar.id), duration: elapsed(bar.durationMs) }),
      t('barRange', { from: elapsed(bar.offsetMs), to: elapsed(bar.offsetMs + bar.durationMs) }),
      bar.kind === 'step' ? t('barShare', { share: share(bar.share) }) : undefined,
      bar.emphasis === 'slowest' ? t('slowestStep') : undefined,
      waitNote(bar)
    ]
      .filter(Boolean)
      .join(', ')
  return { t, locale, elapsed, share, phaseLabel, waitNote, describeBar }
}

const TimelineBar = ({
  bar,
  active,
  onActiveChange
}: {
  bar: StartupTimelineBar
  active: boolean
  onActiveChange: (id: string | undefined) => void
}) => {
  const { t, elapsed, share, phaseLabel, waitNote, describeBar } = useStartupText()
  const duration = elapsed(bar.durationMs)
  const note = waitNote(bar)
  const label = phaseLabel(bar.id)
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
            <span className='hidden min-w-0 truncate @min-[8rem]/bar:inline'>{label}</span>
            <span className='ml-auto hidden shrink-0 font-medium tabular-nums @min-[3rem]/bar:inline'>{duration}</span>
          </span>
        </button>
      </TooltipTrigger>
      <TooltipContent className='grid max-w-64 gap-0.5'>
        <span className='font-medium'>{label}</span>
        <span className='tabular-nums'>
          {duration}
          {bar.kind === 'step' ? ` · ${t('barShare', { share: share(bar.share) })}` : null}
        </span>
        <span className='text-foreground-muted tabular-nums'>
          {`+${elapsed(bar.offsetMs)} → +${elapsed(bar.offsetMs + bar.durationMs)}`}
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
}) => {
  const { t, locale, elapsed } = useStartupText()
  return (
    <div
      role='group'
      aria-label={t('timeline', { duration: elapsed(timeline.totalMs) })}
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
        <span className='absolute left-0'>{0}</span>
        {timeline.ticks.map(tick => (
          <span
            key={tick.offsetMs}
            className='absolute -translate-x-1/2'
            style={{ left: `${tick.left}%` }}
          >
            {formatStartupTick(tick.offsetMs, locale)}
          </span>
        ))}
        <span className='absolute right-0'>{elapsed(timeline.totalMs)}</span>
      </div>
    </div>
  )
}

const PhaseList = ({
  timeline,
  activeId,
  onActiveChange
}: {
  timeline: StartupTimeline
  activeId?: string
  onActiveChange: (id: string | undefined) => void
}) => {
  const { t, elapsed, phaseLabel } = useStartupText()
  return (
    <ol
      aria-label={t('phaseList')}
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
            {phaseLabel(bar.id)}
            {bar.emphasis === 'slowest' ? <span className='sr-only'>{t('slowestSuffix')}</span> : null}
          </span>
          <span className='text-foreground-subtle tabular-nums'>
            <span className='sr-only'>{t('startsAt')}</span>
            {`+${elapsed(bar.offsetMs)}`}
          </span>
          <span className={cn('text-right tabular-nums', bar.emphasis === 'slowest' && 'font-medium')}>
            {elapsed(bar.durationMs)}
          </span>
        </li>
      ))}
    </ol>
  )
}

const TimelineSummary = ({ timings, timeline }: { timings: StartupTimings; timeline: StartupTimeline }) => {
  const ready = timings.readyAt === null ? null : timings.readyAt - timeline.origin
  const firstFrame = timings.firstFrameAt === null ? null : timings.firstFrameAt - timeline.origin
  const { slowest } = timeline
  const { t, elapsed, share, phaseLabel } = useStartupText()
  return (
    <div className='grid gap-1'>
      <div className='flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1'>
        <p className='flex items-baseline gap-1.5'>
          <span className='text-2xl/none font-medium tracking-tight tabular-nums'>
            {elapsed(ready ?? timeline.activeMs)}
          </span>
          <span className='text-xs text-foreground-muted'>{ready === null ? t('recordedSoFar') : t('toReady')}</span>
        </p>
        {firstFrame === null ? null : (
          <p className='text-xs text-foreground-muted'>
            {t.rich('firstFrame', {
              value: () => <span className='font-medium text-foreground tabular-nums'>{`+${elapsed(firstFrame)}`}</span>
            })}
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
            {t.rich('slowest', {
              phase: () => <span className='font-medium text-foreground'>{phaseLabel(slowest.id)}</span>,
              value: () => (
                <span className='tabular-nums'>{`${elapsed(slowest.durationMs)} · ${share(slowest.share)}`}</span>
              )
            })}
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
  const t = useTranslations('viewer.diagnostics.startup')
  return (
    <Section
      title={t('title')}
      surface='plain'
      headingSpacing='compact'
      className={editorSectionClassName}
      contentClassName='gap-3'
      actions={action}
      description={t('description')}
    >
      {error ? (
        <Notice
          tone='warning'
          title={t('unavailable')}
          description={t('unavailableDescription')}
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
          title={t('empty')}
          description={t('emptyDescription')}
        />
      ) : null}
    </Section>
  )
}
