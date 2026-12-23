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
  /** A tick of a schedule that was skipped has no run to open: say why instead. */
  showSkipReason?: boolean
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
}: Omit<WorkflowRunResultProps, 'at' | 'showSkipReason'>) => {
  const t = useTranslations('automationWorkflows.runResult')
  const failed = status === 'failed'
  if (!(linkRun && runId) && !(failed && (runId || error))) return null

  return (
    <ResourceLink
      href={workflowTraceHref(workflowId, runId)}
      className='text-sm'
    >
      {t(runLinkKey(failed, Boolean(runId)))}
    </ResourceLink>
  )
}

/** Why the last tick of a schedule started no run, in the active language. Null when it did. */
export const useSkipReason = () => {
  const t = useTranslations('automationTriggers')
  return ({ lastRunId, lastError }: Pick<AutomationTrigger, 'lastRunId' | 'lastError'>) => {
    if (lastRunId || !lastError) return null
    const reason = scheduleSkipReason(lastError)
    return reason ? t('skipReason', { reason }) : lastError
  }
}

const SkipReason = (trigger: Parameters<ReturnType<typeof useSkipReason>>[0]) => (
  <p className='text-xs text-foreground-muted wrap-anywhere'>{useSkipReason()(trigger)}</p>
)

export const WorkflowRunResult = ({ at, showSkipReason = false, ...run }: WorkflowRunResultProps) => (
  <div className='grid justify-items-start gap-1'>
    <WorkflowRunStatus status={run.status} />
    {run.status !== 'never_run' ? (
      <DateTimeValue
        value={at}
        compact
      />
    ) : null}
    {showSkipReason && run.error && !run.runId ? (
      <SkipReason
        lastRunId={run.runId}
        lastError={run.error}
      />
    ) : (
      <WorkflowRunDetailsLink {...run} />
    )}
  </div>
)
