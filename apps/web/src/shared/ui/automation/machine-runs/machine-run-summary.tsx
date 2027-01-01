'use client'

import type { MouseEvent } from 'react'
import { IconArrowUpRight, IconCheck, IconMinus, IconX } from '@tabler/icons-react'
import { useQuery } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { CopyButton } from '@/components/ui/copy-button'
import { Notice } from '@/components/ui/notice'
import { useWorkflowStepLabel } from '@/i18n/catalog'
import { getBff } from '@/lib/http/bff'
import { useFormatters } from '@/lib/use-formatters'
import { cn } from '@/lib/utils'
import { isActiveRunStatus } from '@/shared/model/automation-run-status'
import { runTriggerLabel } from '@/shared/model/workflow-run-draft'
import { workflowTraceHref } from '@/shared/model/workflow-trace-href'
import { isDevice, runMachine } from '@/shared/model/workflows/workflow-machine'
import { useRunAuthorizationFailure } from '@/shared/ui/automation/use-run-authorization-failure'
import { useRunFailureText } from '@/shared/ui/automation/use-run-failure-text'
import { DateTimeValue } from '@/shared/ui/date-time-value'
import { ResourceLink } from '@/shared/ui/resource-link'
import {
  type WorkflowTranslator,
  recentRunsLabel,
  stepElapsed,
  workflowRunOutcome,
  workflowRunTriggerLabels
} from './machine-run-presentation'
import type {
  ApplicationWorkflowRun,
  ApplicationWorkflowRunPage,
  ApplicationWorkflowRunRow
} from '@/shared/contracts/application-workflow-history'
import type { Route } from 'next'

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

const profileLabel = (
  t: WorkflowTranslator,
  { targetProfileMode, targetProfileName }: Pick<ApplicationWorkflowRun, 'targetProfileMode' | 'targetProfileName'>
) =>
  targetProfileMode === 'temporary'
    ? t('summary.profile.temporary')
    : t('summary.profile.named', { name: targetProfileName ?? t('summary.profile.default') })

/** How the run went: its result, every step it ran with its time, and how it compares with recent runs. */
export const MachineRunSummary = ({
  run,
  recent,
  canViewFullTrace,
  href,
  onOpenRun
}: {
  run: ApplicationWorkflowRun
  recent: ApplicationWorkflowRunRow[] | undefined
  canViewFullTrace: boolean
  href: (runId: string) => Route
  onOpenRun: (runId: string) => void
}) => {
  const t = useTranslations('sharedUi.machineRuns')
  const formatters = useFormatters()
  const stepLabel = useWorkflowStepLabel()
  const others = (recent ?? []).filter(item => item.id !== run.id)
  const outcome = workflowRunOutcome(run, others, t, formatters.locale)
  const failedStep = run.stepResults[outcome.failedIndex]
  const authorizationFailure = useRunAuthorizationFailure(run.failureCode, run.targetKind, run.error)
  const failureText = useRunFailureText()
  const active = isActiveRunStatus(run.status)
  const machine = runMachine(run)
  const profile = machine && isDevice(machine) ? profileLabel(t, run) : null
  const recentLabel = recent ? recentRunsLabel(recent, run.id, t, formatters.locale) : null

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
            (failedStep ? t('summary.stepFailed', { step: stepLabel(failedStep.uses) }) : t('summary.couldNotStart'))
          }
          description={authorizationFailure?.description ?? failureText(failedStep?.error ?? run.error, run.startedAt)}
          tone='danger'
        >
          {run.failureRequestId ? (
            <p className='flex items-center gap-1'>
              {t('summary.requestId')} <code className='font-mono text-xs'>{run.failureRequestId}</code>
              <CopyButton
                value={run.failureRequestId}
                label={t('summary.copyRequestId')}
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
          aria-label={t('summary.steps')}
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
                <span className='font-medium text-foreground'>{stepLabel(step.uses)}</span>
                <span className='text-foreground-muted'>{` · ${step.stepId}`}</span>
                {step.output?.commandOutcome === 'uncertain' ? (
                  <span className='mt-0.5 block text-xs text-foreground-muted'>{t('summary.uncertain')}</span>
                ) : null}
                {step.status === 'skipped' ? (
                  <span className='mt-0.5 block text-xs text-foreground-muted'>{t('summary.skipped')}</span>
                ) : null}
              </span>
              <span className='text-foreground-muted tabular-nums'>{stepElapsed(step, formatters.locale)}</span>
            </li>
          ))}
        </ol>
      ) : null}
      {recent && recent.length > 1 ? (
        <div className='grid gap-1.5'>
          <div className='flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-sm'>
            <span className='font-medium text-foreground'>{t('summary.lastRuns', { count: recent.length })}</span>
            {recentLabel ? <span className='text-foreground-muted'>{recentLabel}</span> : null}
          </div>
          <ol
            aria-label={t('summary.recentAria', { count: recent.length })}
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
                  aria-label={t('summary.recentRunAria', {
                    status: runStatusLabel(t, item.status),
                    date: formatters.dateTime(item.createdAt)
                  })}
                  title={runStatusLabel(t, item.status)}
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
          {t('summary.run')} <code className='font-mono'>{run.id.slice(0, 8)}</code>
          <CopyButton
            value={run.id}
            label={t('summary.copyRunId')}
            iconOnly
            size='icon-sm'
            variant='ghost'
          />
        </span>
        <span aria-hidden>{'·'}</span>
        <span>{runTriggerLabel(run, workflowRunTriggerLabels(t))}</span>
        <span aria-hidden>{'·'}</span>
        {profile ? (
          <>
            <span>{profile}</span>
            <span aria-hidden>{'·'}</span>
          </>
        ) : null}
        <DateTimeValue
          value={run.startedAt ?? run.createdAt}
          compact
        />
        {run.automationName && canViewFullTrace ? (
          <>
            <span aria-hidden>{'·'}</span>
            <ResourceLink
              href={workflowTraceHref(run.automationId, run.id)}
              aria-label={t('summary.openTrace')}
              className='inline-flex items-center gap-0.5 font-medium'
            >
              {t('summary.fullTrace')}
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

const runStatusKeys: Record<string, 'passed' | 'failed' | 'stopped' | 'running' | 'queued'> = {
  success: 'passed',
  failed: 'failed',
  canceled: 'stopped',
  running: 'running',
  queued: 'queued'
}
const runStatusLabel = (t: WorkflowTranslator, status: string) => {
  const key = runStatusKeys[status]
  return key ? t(`summary.status.${key}`) : status
}

const runStatusBarClassName = (status: string) => {
  if (status === 'success') return 'bg-success/70'
  if (status === 'failed') return 'bg-danger'
  if (isActiveRunStatus(status)) return 'bg-info/70'
  return 'bg-foreground-subtle/50'
}

const StepStatusIcon = ({ status }: { status: string }) => {
  const t = useTranslations('sharedUi.machineRuns')
  const className = 'mt-0.5 size-4 shrink-0'
  if (status === 'success')
    return (
      <IconCheck
        aria-label={t('summary.status.passed')}
        className={cn(className, 'text-success')}
      />
    )
  if (status === 'failed')
    return (
      <IconX
        aria-label={t('summary.status.failed')}
        className={cn(className, 'text-danger')}
      />
    )
  return (
    <IconMinus
      aria-label={t('summary.skipped')}
      className={cn(className, 'text-foreground-subtle')}
    />
  )
}
