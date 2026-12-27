'use client'

import { scheduleSkipReason } from '@rebroid/core/automation/schedule-skips'
import { useTranslations } from 'next-intl'
import { Badge } from '@/components/ui/badge'
import { workflowTraceHref } from '@/shared/model/workflow-trace-href'
import { DateTimeValue } from '@/shared/ui/date-time-value'
import { ResourceLink } from '@/shared/ui/resource-link'
import type { AutomationLastStatus, AutomationTrigger } from '@/shared/contracts/automation'

const statusVariant = (status: AutomationLastStatus) => {
  if (status === 'success') return 'success'
  if (status === 'failed') return 'danger'
  return 'neutral'
}

type WorkflowRunResultProps = {
  status: AutomationLastStatus
  at: string | null
  error: string | null
  workflowId: string
  runId?: string | null
  linkRun?: boolean
  /** When a schedule's last tick was skipped. It has no run to open, so say why instead. */
  skippedAt?: string
}

export const WorkflowRunStatus = ({ status }: { status: AutomationLastStatus }) => {
  const t = useTranslations('automationWorkflows.runResult')
  return status === 'never_run' ? (
    <span className='text-foreground-muted'>{t('status', { status })}</span>
  ) : (
    <Badge variant={statusVariant(status)}>{t('status', { status })}</Badge>
  )
}

const runLinkKey = (failed: boolean, hasRun: boolean) => {
  if (!hasRun) return 'openHistory'
  return failed ? 'viewFailure' : 'openRun'
}

export const WorkflowRunDetailsLink = ({
  status,
  error,
  workflowId,
  runId,
  linkRun
}: Omit<WorkflowRunResultProps, 'at' | 'skippedAt'>) => {
  const t = useTranslations('automationWorkflows.runResult')
  const failed = status === 'failed'
  if (!(linkRun && runId) && !(failed && (runId || error))) return null

  return (
    <ResourceLink
      href={workflowTraceHref(workflowId, runId)}
      className='truncate text-sm'
    >
      {t(runLinkKey(failed, Boolean(runId)))}
    </ResourceLink>
  )
}

/** Why a schedule or a webhook delivery started no run, in the active language when the reason is known. */
export const useSkipReasonText = () => {
  const t = useTranslations('automationTriggers')
  return (message: string) => {
    const reason = scheduleSkipReason(message)
    return reason ? t('skipReason', { reason }) : message
  }
}

/** Why the last tick of a schedule started no run. Null when it did. */
export const useSkipReason = () => {
  const reasonText = useSkipReasonText()
  return ({ lastRunId, lastError }: Pick<AutomationTrigger, 'lastRunId' | 'lastError'>) => {
    if (lastRunId || !lastError) return null
    return reasonText(lastError)
  }
}

const SkippedResult = ({ at, error }: { at: string; error: string | null }) => {
  const t = useTranslations('automationWorkflows.runResult')
  return (
    <div className='grid gap-1'>
      <div className='flex items-center gap-2'>
        <Badge variant='warning'>{t('skipped')}</Badge>
        <DateTimeValue
          value={at}
          compact
        />
      </div>
      <span className='truncate text-xs text-foreground-muted'>
        {useSkipReason()({ lastRunId: null, lastError: error })}
      </span>
    </div>
  )
}

/** The last run of a schedule in a grid: how it ended, with a link, above when it was. */
export const WorkflowRunResult = ({ at, skippedAt, ...run }: WorkflowRunResultProps) =>
  skippedAt ? (
    <SkippedResult
      at={skippedAt}
      error={run.error}
    />
  ) : (
    <div className='grid gap-1'>
      <div className='flex items-center gap-2'>
        <WorkflowRunStatus status={run.status} />
        <WorkflowRunDetailsLink {...run} />
      </div>
      {run.status !== 'never_run' ? (
        <DateTimeValue
          value={at}
          compact
        />
      ) : null}
    </div>
  )
