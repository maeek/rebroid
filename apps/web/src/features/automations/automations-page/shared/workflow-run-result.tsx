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
      className='text-sm'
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

const SkipReason = (trigger: Parameters<ReturnType<typeof useSkipReason>>[0]) => (
  <p className='text-xs text-foreground-muted wrap-anywhere'>{useSkipReason()(trigger)}</p>
)

const SkippedResult = ({ at, error }: { at: string; error: string | null }) => {
  const t = useTranslations('automationWorkflows.runResult')
  return (
    <div className='grid justify-items-start gap-1'>
      <Badge variant='warning'>{t('skipped')}</Badge>
      <DateTimeValue
        value={at}
        compact
      />
      <SkipReason
        lastRunId={null}
        lastError={error}
      />
    </div>
  )
}

export const WorkflowRunResult = ({ at, skippedAt, ...run }: WorkflowRunResultProps) =>
  skippedAt ? (
    <SkippedResult
      at={skippedAt}
      error={run.error}
    />
  ) : (
    <div className='grid justify-items-start gap-1'>
      <WorkflowRunStatus status={run.status} />
      {run.status !== 'never_run' ? (
        <DateTimeValue
          value={at}
          compact
        />
      ) : null}
      <WorkflowRunDetailsLink {...run} />
    </div>
  )
