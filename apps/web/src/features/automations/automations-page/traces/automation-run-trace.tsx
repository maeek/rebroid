'use client'

import { useCallback, useState } from 'react'
import { IconFileText, IconListCheck, IconListDetails, IconPlayerStop } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { MutationButton } from '@/components/ui/mutation-button'
import { Notice } from '@/components/ui/notice'
import { TabsList, TabsPanel, TabsRoot, TabsTrigger } from '@/components/ui/tabs'
import { useWorkflowStepLabel } from '@/i18n/catalog'
import { useFormatters } from '@/lib/use-formatters'
import { workflowRunFailureMessage } from '@/shared/model/failures/workflow-failure'
import { AutomationRunEventsPanel } from '@/shared/ui/automation/automation-run-live-events'
import { useRunAuthorizationFailure } from '@/shared/ui/automation/use-run-authorization-failure'
import { useWorkflowRunUpdates } from '@/shared/ui/automation/use-workflow-run-updates'
import { WorkflowRunProgress } from '@/shared/ui/automation/workflow-run-progress'
import { WorkflowRunSummaryPanel } from '@/shared/ui/automation/workflow-run-summary-panel'
import { DateTimeValue } from '@/shared/ui/date-time-value'
import { AutomationRunSteps, elapsedMs } from './automation-run-steps'
import type { AutomationRun } from '@/shared/contracts/automation'

type TraceTranslator = ReturnType<typeof useTranslations<'automationRuns.trace'>>

/** The trigger of a run, or the draft label when it tested unsaved editor changes. */
const runSourceLabel = (t: TraceTranslator, run: { trigger: string; draft?: boolean }) =>
  run.draft ? t('draftTrigger') : t('trigger', { trigger: run.trigger })

const runDuration = (format: ReturnType<typeof useFormatters>, start: string | null, end: string | null) => {
  const ms = elapsedMs(start, end)
  return ms === null ? '—' : format.duration(ms)
}

export function AutomationRunTrace({
  run,
  showTargetId,
  refresh
}: {
  run: AutomationRun
  showTargetId: boolean
  refresh: () => Promise<unknown>
}) {
  const t = useTranslations('automationRuns.trace')
  const stepLabel = useWorkflowStepLabel()
  const format = useFormatters()
  const [tab, setTab] = useState('summary')
  const [ocrStep, setOcrStep] = useState<{ stepId: string; path?: string | null }>()
  const [jumpToFailure, setJumpToFailure] = useState(false)
  const { feed, active, stopping, stop, stopError } = useWorkflowRunUpdates(run, tab === 'events', refresh)
  const failureIndex = run.stepResults.findIndex(step => step.status === 'failed')
  const failedStep = run.stepResults[failureIndex]
  const authorizationFailure = useRunAuthorizationFailure(run.failureCode, run.targetKind)
  const clearStepFocus = useCallback(() => setJumpToFailure(false), [])
  const showStepOcrEvents = useCallback((step: { stepId: string; path?: string | null }) => {
    setOcrStep(step)
    setTab('events')
  }, [])
  return (
    <TabsRoot
      value={tab}
      onValueChange={setTab}
      className='grid min-w-0 gap-6'
    >
      <TabsList
        ariaLabel={t('tabsLabel')}
        variant='resource'
        actions={
          active ? (
            <MutationButton
              animate
              variant='secondary'
              size='sm'
              pending={stopping}
              pendingLabel={t('stopping')}
              onClick={() => void stop()}
            >
              <IconPlayerStop className='size-4' /> {t('stop')}
            </MutationButton>
          ) : undefined
        }
      >
        <TabsTrigger
          value='summary'
          icon={<IconFileText className='size-4' />}
        >
          {t('tabs.summary')}
        </TabsTrigger>
        <TabsTrigger
          value='steps'
          icon={<IconListCheck className='size-4' />}
        >
          {t('tabs.steps')}
        </TabsTrigger>
        <TabsTrigger
          value='events'
          icon={<IconListDetails className='size-4' />}
        >
          {t('tabs.events')}
        </TabsTrigger>
      </TabsList>
      {stopError ? (
        <Notice
          tone='danger'
          title={t('stopFailed')}
        />
      ) : null}
      <TabsPanel
        value='summary'
        className='grid min-w-0 gap-5'
      >
        {tab === 'summary' ? (
          <WorkflowRunProgress
            runId={run.id}
            status={feed.status}
            events={feed.events}
            stopping={stopping}
            streamError={feed.streamError}
          />
        ) : null}
        {run.status === 'failed' ? (
          <Notice
            tone='danger'
            title={authorizationFailure?.title ?? t('failed')}
            description={
              authorizationFailure?.description ??
              workflowRunFailureMessage(failedStep?.error ?? run.error, run.startedAt)
            }
            actions={
              failedStep ? (
                <Button
                  type='button'
                  variant='secondary'
                  size='sm'
                  onClick={() => {
                    setJumpToFailure(true)
                    setTab('steps')
                  }}
                >
                  {t('viewFailedStep')}
                </Button>
              ) : undefined
            }
          >
            {failedStep ? (
              <p>{t('failedStep', { number: failureIndex + 1, label: stepLabel(failedStep.uses) })}</p>
            ) : null}
          </Notice>
        ) : null}
        <WorkflowRunSummaryPanel
          fields={[
            { label: t('fields.runId'), value: run.id, copyValue: run.id, code: true },
            ...(run.failureRequestId
              ? [
                  {
                    label: t('fields.requestId'),
                    value: run.failureRequestId,
                    copyValue: run.failureRequestId,
                    code: true
                  }
                ]
              : []),
            ...(showTargetId
              ? [
                  {
                    label:
                      run.targetKind === 'virtual-machine' ? t('fields.targetMachineId') : t('fields.targetDeviceId'),
                    value: run.targetDeviceId,
                    copyValue: run.targetDeviceId,
                    code: true
                  }
                ]
              : []),
            ...(run.targetKind === 'managed'
              ? [
                  {
                    label: t('fields.profile'),
                    value:
                      run.targetProfileMode === 'temporary'
                        ? t('profileTemporary')
                        : (run.targetProfileName ?? t('profileDefault'))
                  }
                ]
              : []),
            { label: t('fields.trigger'), value: runSourceLabel(t, run) },
            {
              label: t('fields.created'),
              value: (
                <DateTimeValue
                  value={run.createdAt}
                  className='text-sm text-foreground'
                  compact
                  showSeconds
                />
              )
            },
            {
              label: t('fields.started'),
              value: (
                <DateTimeValue
                  value={run.startedAt}
                  className='text-sm text-foreground'
                  compact
                  showSeconds
                />
              )
            },
            {
              label: t('fields.finished'),
              value: (
                <DateTimeValue
                  value={run.completedAt}
                  className='text-sm text-foreground'
                  compact
                  showSeconds
                />
              )
            },
            { label: t('fields.duration'), value: runDuration(format, run.startedAt, run.completedAt) }
          ]}
        />
      </TabsPanel>
      <TabsPanel value='steps'>
        <AutomationRunSteps
          steps={run.stepResults}
          focusIndex={jumpToFailure ? failureIndex : undefined}
          onFocusComplete={clearStepFocus}
          onShowOcrEvents={showStepOcrEvents}
        />
      </TabsPanel>
      <TabsPanel value='events'>
        {tab === 'events' ? (
          <AutomationRunEventsPanel
            run={run}
            feed={feed}
            ocrStep={ocrStep}
            onClearOcrStep={() => setOcrStep(undefined)}
          />
        ) : null}
      </TabsPanel>
    </TabsRoot>
  )
}
