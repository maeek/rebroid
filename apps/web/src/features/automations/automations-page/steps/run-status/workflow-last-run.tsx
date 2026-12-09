'use client'

import { createContext, useContext, useMemo, type ReactNode } from 'react'
import { IconCheck, IconPlayerSkipForward, IconX } from '@tabler/icons-react'
import { useQuery } from '@tanstack/react-query'
import { getBff } from '@/lib/http/bff'
import { cn } from '@/lib/utils'
import { isActiveRunStatus } from '@/shared/model/automation-run-status'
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

const statusText: Record<WorkflowLastRun['status'], string> = {
  queued: 'Queued',
  running: 'Running',
  success: 'Passed',
  failed: 'Failed',
  canceled: 'Canceled'
}

const stepText: Record<StepOutcome['status'], string> = { success: 'Passed', failed: 'Failed', skipped: 'Skipped' }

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

export const formatStepDuration = (ms: number) => (ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`)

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

/** Shows the latest run's result on each step, and follows a run that is still queued or running. */
export function WorkflowLastRunProvider({
  workflowId,
  initial,
  children
}: {
  workflowId: string
  initial: WorkflowLastRun | null
  children: ReactNode
}) {
  if (initial && isActiveRunStatus(initial.status)) {
    return (
      <LiveLastRunProvider
        workflowId={workflowId}
        initial={initial}
      >
        {children}
      </LiveLastRunProvider>
    )
  }
  return (
    <LastRunValue
      workflowId={workflowId}
      run={initial}
    >
      {children}
    </LastRunValue>
  )
}

function LiveLastRunProvider({
  workflowId,
  initial,
  children
}: {
  workflowId: string
  initial: WorkflowLastRun
  children: ReactNode
}) {
  const live = useQuery({
    queryKey: ['workflow-editor-last-run', workflowId, initial.id],
    queryFn: async ({ signal }) => {
      const params = new URLSearchParams({ workflow: workflowId })
      const run = await getBff<AutomationRun>(
        `/api/bff/automations/runs/${encodeURIComponent(initial.id)}?${params}`,
        signal
      )
      return toLastRun(run, initial)
    },
    refetchInterval: query => (query.state.data && !isActiveRunStatus(query.state.data.status) ? false : 2000),
    retry: false
  })
  return (
    <LastRunValue
      workflowId={workflowId}
      run={live.data ?? initial}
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

export const useHasWorkflowLastRun = () => Boolean(useContext(LastRunContext))

/** The latest run's outcome for one step, in a slot that keeps its width while results arrive. */
export function StepLastRunStatus({ stepId }: { stepId: string }) {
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
  const duration = outcome.durationMs === null ? '' : ` in ${formatStepDuration(outcome.durationMs)}`
  const label = `Last run: ${stepText[outcome.status]}${outcome.status === 'skipped' ? '' : duration}`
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
        Last run{' '}
        <span
          className={cn(
            'font-medium',
            run.status === 'failed' && 'text-danger',
            run.status === 'success' && 'text-foreground',
            active && 'text-primary'
          )}
        >
          {statusText[run.status].toLowerCase()}
        </span>
        {active && done > 0 ? ` · ${done} ${done === 1 ? 'step' : 'steps'} done` : null}
      </span>
      <span aria-hidden>·</span>
      <DateTimeValue
        compact
        value={run.createdAt}
      />
      <ResourceLink href={workflowTraceHref(workflowId, run.id)}>View run</ResourceLink>
    </span>
  )
}
