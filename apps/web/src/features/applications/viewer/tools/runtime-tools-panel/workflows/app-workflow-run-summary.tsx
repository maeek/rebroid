'use client'

import type { MouseEvent } from 'react'
import { IconArrowUpRight, IconCheck, IconMinus, IconX } from '@tabler/icons-react'
import { useQuery } from '@tanstack/react-query'
import { CopyButton } from '@/components/ui/copy-button'
import { Notice } from '@/components/ui/notice'
import { getBff } from '@/lib/http/bff'
import { cn } from '@/lib/utils'
import { isActiveRunStatus } from '@/shared/model/automation-run-status'
import { workflowAuthorizationFailure, workflowRunFailureMessage } from '@/shared/model/failures/workflow-failure'
import { workflowRunStepLabel } from '@/shared/model/workflow-action-presentation'
import { runTriggerLabel } from '@/shared/model/workflow-run-draft'
import { workflowTraceHref } from '@/shared/model/workflow-trace-href'
import { DateTimeValue } from '@/shared/ui/date-time-value'
import { ResourceLink } from '@/shared/ui/resource-link'
import {
  recentRunsLabel,
  stepElapsed,
  workflowRunOutcome,
  workflowRunTriggerLabels
} from './app-workflow-run-presentation'
import type {
  ApplicationWorkflowRun,
  ApplicationWorkflowRunPage,
  ApplicationWorkflowRunRow
} from '@/shared/contracts/application-workflow-history'

const recentRunCount = 10

export const useRecentWorkflowRuns = (endpoint: string, workflowId: string, enabled: boolean) =>
  useQuery({
    queryKey: ['application-workflow-runs', endpoint, 'recent', workflowId],
    queryFn: ({ signal }) => {
      const params = new URLSearchParams({ workflowId, page: '0', pageSize: String(recentRunCount) })
      return getBff<ApplicationWorkflowRunPage>(`${endpoint}?${params}`, signal)
    },
    enabled,
    staleTime: 10_000,
    retry: false
  })

const plainClick = (event: MouseEvent) =>
  event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey

/** How the run went: its result, every step it ran with its time, and how it compares with recent runs. */
export const AppWorkflowRunSummary = ({
  run,
  recent,
  canViewFullTrace,
  href,
  onOpenRun
}: {
  run: ApplicationWorkflowRun
  recent: ApplicationWorkflowRunRow[] | undefined
  canViewFullTrace: boolean
  href: (runId: string) => string
  onOpenRun: (runId: string) => void
}) => {
  const others = (recent ?? []).filter(item => item.id !== run.id)
  const outcome = workflowRunOutcome(run, others)
  const failedStep = run.stepResults[outcome.failedIndex]
  const authorizationFailure = workflowAuthorizationFailure(run.failureCode)
  const active = isActiveRunStatus(run.status)
  const profile =
    run.targetProfileMode === 'temporary' ? 'temporary profile' : `${run.targetProfileName ?? 'default'} profile`
  const recentLabel = recent ? recentRunsLabel(recent, run.id) : null

  return (
    <div className='grid min-w-0 gap-4'>
      {active ? null : (
        <div className='grid gap-0.5'>
          <p className='text-base font-medium text-foreground'>{outcome.headline}</p>
          {outcome.detail ? <p className='text-sm text-foreground-muted'>{outcome.detail}</p> : null}
        </div>
      )}
      {run.status === 'failed' ? (
        <Notice
          title={
            authorizationFailure?.title ??
            (failedStep ? `${workflowRunStepLabel(failedStep.uses)} failed` : 'The workflow could not start')
          }
          description={
            authorizationFailure?.description ??
            workflowRunFailureMessage(failedStep?.error ?? run.error, run.startedAt)
          }
          tone='danger'
        >
          {run.failureRequestId ? (
            <p className='flex items-center gap-1'>
              Request ID <code className='font-mono text-xs'>{run.failureRequestId}</code>
              <CopyButton
                value={run.failureRequestId}
                label='Copy request ID'
                iconOnly
                size='icon-sm'
                variant='ghost'
              />
            </p>
          ) : null}
        </Notice>
      ) : null}
      {run.stepResults.length ? (
        <ol
          aria-label='Steps'
          className='grid overflow-hidden rounded-panel bg-surface-editor'
        >
          {run.stepResults.map((step, index) => (
            <li
              key={`${step.path ?? step.stepId}:${index}`}
              className={cn(
                'grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-x-3 border-surface-border/40 px-4 py-2.5 text-sm not-last:border-b',
                step.status === 'failed' && 'bg-danger/8'
              )}
            >
              <StepStatusIcon status={step.status} />
              <span className={cn('min-w-0', step.parentStepId && 'pl-4')}>
                <span className='font-medium text-foreground'>{workflowRunStepLabel(step.uses)}</span>
                <span className='text-foreground-muted'> · {step.stepId}</span>
                {step.status === 'skipped' ? (
                  <span className='mt-0.5 block text-xs text-foreground-muted'>Skipped</span>
                ) : null}
              </span>
              <span className='text-foreground-muted tabular-nums'>{stepElapsed(step)}</span>
            </li>
          ))}
        </ol>
      ) : null}
      {recent && recent.length > 1 ? (
        <div className='grid gap-1.5'>
          <div className='flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-sm'>
            <span className='font-medium text-foreground'>Last {recent.length} runs</span>
            {recentLabel ? <span className='text-foreground-muted'>{recentLabel}</span> : null}
          </div>
          <ol
            aria-label={`Last ${recent.length} runs, oldest first`}
            className='flex gap-1'
          >
            {recent.toReversed().map(item => (
              <li
                key={item.id}
                className='min-w-0 flex-1'
              >
                <a
                  href={href(item.id)}
                  aria-current={item.id === run.id ? 'true' : undefined}
                  aria-label={`${runStatusLabel(item.status)} run from ${new Date(item.createdAt).toLocaleString()}`}
                  title={runStatusLabel(item.status)}
                  onClick={event => {
                    if (!plainClick(event) || item.id === run.id) return
                    event.preventDefault()
                    onOpenRun(item.id)
                  }}
                  className={cn(
                    'block h-2 rounded-full outline-offset-2 transition-opacity hover:opacity-80',
                    runStatusBarClassName(item.status),
                    item.id === run.id && 'outline-2 outline-foreground'
                  )}
                />
              </li>
            ))}
          </ol>
        </div>
      ) : null}
      <p className='flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-foreground-muted'>
        <span className='inline-flex items-center gap-0.5'>
          Run <code className='font-mono'>{run.id.slice(0, 8)}</code>
          <CopyButton
            value={run.id}
            label='Copy run ID'
            iconOnly
            size='icon-sm'
            variant='ghost'
          />
        </span>
        <span aria-hidden>·</span>
        <span>{runTriggerLabel(run, workflowRunTriggerLabels)}</span>
        <span aria-hidden>·</span>
        <span>{profile}</span>
        <span aria-hidden>·</span>
        <DateTimeValue
          value={run.startedAt ?? run.createdAt}
          compact
        />
        {run.automationName && canViewFullTrace ? (
          <>
            <span aria-hidden>·</span>
            <ResourceLink
              href={workflowTraceHref(run.automationId, run.id)}
              aria-label='Open full trace'
              className='inline-flex items-center gap-0.5 font-medium'
            >
              Full trace
              <IconArrowUpRight
                className='size-3'
                aria-hidden
              />
            </ResourceLink>
          </>
        ) : null}
      </p>
    </div>
  )
}

const runStatusLabels: Record<string, string> = {
  success: 'Passed',
  failed: 'Failed',
  canceled: 'Stopped',
  running: 'Running',
  queued: 'Queued'
}
const runStatusLabel = (status: string) => runStatusLabels[status] ?? status

const runStatusBarClassName = (status: string) => {
  if (status === 'success') return 'bg-success/70'
  if (status === 'failed') return 'bg-danger'
  if (isActiveRunStatus(status)) return 'bg-info/70'
  return 'bg-foreground-subtle/50'
}

const StepStatusIcon = ({ status }: { status: string }) => {
  const className = 'mt-0.5 size-4 shrink-0'
  if (status === 'success')
    return (
      <IconCheck
        aria-label='Passed'
        className={cn(className, 'text-success')}
      />
    )
  if (status === 'failed')
    return (
      <IconX
        aria-label='Failed'
        className={cn(className, 'text-danger')}
      />
    )
  return (
    <IconMinus
      aria-label='Skipped'
      className={cn(className, 'text-foreground-subtle')}
    />
  )
}
