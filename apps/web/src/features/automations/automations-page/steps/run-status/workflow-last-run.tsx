'use client'

import { createContext, useContext, useMemo, type ReactNode } from 'react'
import { IconCheck, IconPlayerSkipForward, IconX } from '@tabler/icons-react'
import { useQuery } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { getBff } from '@/lib/http/bff'
import { useFormatters } from '@/lib/use-formatters'
import { cn } from '@/lib/utils'
import { isActiveRunStatus } from '@/shared/model/automation-run-status'
import { useLiveQueryOptions } from '@/shared/model/live/use-live-query-options'
import { workflowTraceHref } from '@/shared/model/workflow-trace-href'
import { DateTimeValue } from '@/shared/ui/date-time-value'
import { ResourceLink } from '@/shared/ui/resource-link'
import type { WorkflowLastRun, WorkflowLastRunStep } from '../../editor/types'
import type { AutomationRun } from '@/shared/contracts/automation'

type StepOutcome = { status: WorkflowLastRunStep['status']; durationMs: number | null }

type LastRunState = {
  workflowId: string
  run: WorkflowLastRun
  steps: ReadonlyMap<string, StepOutcome>
}

const LastRunContext = createContext<LastRunState | null>(null)

/** Which run the editor shows the results of, for what else it has to say. */
export const useLastRun = () => {
  const state = useContext(LastRunContext)
  return useMemo(() => (state ? { workflowId: state.workflowId, runId: state.run.id } : null), [state])
}

const durationMs = ({ startedAt, completedAt }: WorkflowLastRunStep) => {
  const value = Date.parse(completedAt) - Date.parse(startedAt)
  return Number.isFinite(value) && value >= 0 ? value : null
}

/** A repeat runs its steps many times: one failure marks the step failed, otherwise its latest result stands. */
const outcomesByStep = (results: WorkflowLastRunStep[]) => {
  const outcomes = new Map<string, StepOutcome>()
  for (const result of results) {
    if (outcomes.get(result.stepId)?.status === 'failed') continue
    outcomes.set(result.stepId, { status: result.status, durationMs: durationMs(result) })
  }
  return outcomes
}

const useStepDuration = () => {
  const format = useFormatters()
  return (ms: number) => format.duration(ms, { roundMilliseconds: false })
}

const toLastRun = (run: AutomationRun, previous: WorkflowLastRun): WorkflowLastRun => ({
  ...previous,
  status: run.status,
  stepResults: run.stepResults.map(({ stepId, status, startedAt, completedAt }) => ({
    stepId,
    status,
    startedAt,
    completedAt
  }))
})

/**
 * Shows the latest run's result on each step, and follows a run that is still queued or running.
 * It renders the same tree whether or not it follows a run, so a run starting or finishing never
 * remounts the step list and its open dialogs, drafts and selections.
 */
export function WorkflowLastRunProvider({
  workflowId,
  initial,
  children
}: {
  workflowId: string
  initial: WorkflowLastRun | null
  children: ReactNode
}) {
  const following = initial !== null && isActiveRunStatus(initial.status)
  // The run itself rather than `runs`, which stays silent while its steps finish.
  const { refetchInterval, ...liveOptions } = useLiveQueryOptions(initial ? [`run:${initial.id}`] : [], 2_000)
  const live = useQuery({
    queryKey: ['workflow-editor-last-run', workflowId, initial?.id],
    queryFn: async ({ signal }) => {
      if (!initial) throw new Error('There is no run to follow.')
      const params = new URLSearchParams({ workflow: workflowId })
      const run = await getBff<AutomationRun>(
        `/api/bff/automations/runs/${encodeURIComponent(initial.id)}?${params}`,
        signal
      )
      return toLastRun(run, initial)
    },
    enabled: following,
    ...liveOptions,
    refetchInterval: query =>
      query.state.data && !isActiveRunStatus(query.state.data.status) ? false : refetchInterval,
    retry: false
  })
  return (
    <LastRunValue
      workflowId={workflowId}
      run={following ? (live.data ?? initial) : initial}
    >
      {children}
    </LastRunValue>
  )
}

function LastRunValue({
  workflowId,
  run,
  children
}: {
  workflowId: string
  run: WorkflowLastRun | null
  children: ReactNode
}) {
  const value = useMemo(
    () => (run ? { workflowId, run, steps: outcomesByStep(run.stepResults) } : null),
    [run, workflowId]
  )
  return <LastRunContext.Provider value={value}>{children}</LastRunContext.Provider>
}

/** The latest run's outcome for one step, in a slot that keeps its width while results arrive. */
export function StepLastRunStatus({ stepId }: { stepId: string }) {
  const t = useTranslations('automationSteps.lastRun')
  const formatStepDuration = useStepDuration()
  const state = useContext(LastRunContext)
  if (!state) return null
  const outcome = state.steps.get(stepId.trim())
  if (!outcome) {
    return (
      <span
        aria-hidden
        className='w-16 max-sm:hidden'
      />
    )
  }
  const Icon = { success: IconCheck, failed: IconX, skipped: IconPlayerSkipForward }[outcome.status]
  const status = t(`stepStatus.${outcome.status}`)
  const label =
    outcome.status === 'skipped' || outcome.durationMs === null
      ? t('stepLabel', { status })
      : t('stepLabelWithDuration', { status, duration: formatStepDuration(outcome.durationMs) })
  return (
    <span
      role='img'
      aria-label={label}
      title={label}
      data-step-run-status={outcome.status}
      className={cn(
        'flex w-16 shrink-0 items-center justify-end gap-1 text-xs whitespace-nowrap tabular-nums max-sm:w-auto',
        outcome.status === 'failed' ? 'text-danger' : 'text-foreground-muted'
      )}
    >
      <Icon
        aria-hidden
        className={cn('size-3.5 shrink-0', outcome.status === 'success' && 'text-success')}
        strokeWidth={2.5}
      />
      <span className='max-sm:hidden'>
        {outcome.status !== 'skipped' && outcome.durationMs !== null ? formatStepDuration(outcome.durationMs) : ''}
      </span>
    </span>
  )
}

/** One line under the step sequence heading: the latest run, when it happened and a link to its trace. */
export function WorkflowLastRunSummary() {
  const t = useTranslations('automationSteps.lastRun')
  const state = useContext(LastRunContext)
  if (!state) return null
  const { run, workflowId } = state
  const done = run.stepResults.length
  const active = isActiveRunStatus(run.status)
  return (
    <span
      role='status'
      className='flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-sm text-foreground-muted'
    >
      <span>
        {t.rich('summary', {
          status: run.status,
          strong: chunks => (
            <span
              className={cn(
                'font-medium',
                run.status === 'failed' && 'text-danger',
                run.status === 'success' && 'text-foreground',
                active && 'text-primary'
              )}
            >
              {chunks}
            </span>
          )
        })}
        {active && done > 0 ? t('stepsDone', { count: done }) : null}
      </span>
      <span aria-hidden>{'·'}</span>
      <DateTimeValue
        compact
        value={run.createdAt}
      />
      <ResourceLink href={workflowTraceHref(workflowId, run.id)}>{t('viewRun')}</ResourceLink>
    </span>
  )
}

/** The latest run's result for one step, for the inspector's Last run tab. */
export function StepLastRunDetails({ stepId }: { stepId: string }) {
  const t = useTranslations('automationSteps.lastRun')
  const formatStepDuration = useStepDuration()
  const state = useContext(LastRunContext)
  if (!state) return <p className='text-sm text-foreground-muted'>{t('neverRun')}</p>
  const outcome = state.steps.get(stepId.trim())
  const { run, workflowId } = state
  return (
    <div className='grid gap-3 text-sm'>
      {outcome ? (
        <dl className='grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2'>
          <dt className='text-foreground-muted'>{t('result')}</dt>
          <dd className={cn('font-medium', outcome.status === 'failed' && 'text-danger')}>
            {t(`stepStatus.${outcome.status}`)}
          </dd>
          <dt className='text-foreground-muted'>{t('duration')}</dt>
          <dd className='tabular-nums'>{outcome.durationMs === null ? '—' : formatStepDuration(outcome.durationMs)}</dd>
          <dt className='text-foreground-muted'>{t('run')}</dt>
          <dd>
            <DateTimeValue
              compact
              value={run.createdAt}
            />
          </dd>
        </dl>
      ) : (
        <p className='text-foreground-muted'>{t('stepNotRun')}</p>
      )}
      <ResourceLink href={workflowTraceHref(workflowId, run.id)}>{t('viewRun')}</ResourceLink>
    </div>
  )
}
