'use client'

import { useCallback, useState } from 'react'
import { containerCommandUses } from '@rebroid/core/automation/command-registry'
import { IconAlertTriangle, IconFileText, IconListCheck, IconListDetails, IconPlayerStop } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { MutationButton } from '@/components/ui/mutation-button'
import { Notice } from '@/components/ui/notice'
import { TabsList, TabsPanel, TabsRoot, TabsTrigger } from '@/components/ui/tabs'
import { useWorkflowStepLabel } from '@/i18n/catalog'
import { useFormatters } from '@/lib/use-formatters'
import { AutomationRunEventsPanel } from '@/shared/ui/automation/automation-run-live-events'
import { useRunAuthorizationFailure } from '@/shared/ui/automation/use-run-authorization-failure'
import { useRunFailureText } from '@/shared/ui/automation/use-run-failure-text'
import { useStopRun } from '@/shared/ui/automation/use-stop-run'
import { useWorkflowRunUpdates } from '@/shared/ui/automation/use-workflow-run-updates'
import { WorkflowRunProgress } from '@/shared/ui/automation/workflow-run-progress'
import { WorkflowRunSummaryPanel } from '@/shared/ui/automation/workflow-run-summary-panel'
import { DateTimeValue } from '@/shared/ui/date-time-value'
import { PageBarAction } from '@/shared/ui/page/page-action-bar'
import { AutomationRunSteps, elapsedMs } from './automation-run-steps'
import { CreatedInRunList, RunChildren } from './run-outcome-lists'
import type { AutomationRun, WorkflowMachine } from '@/shared/contracts/automation'

type TraceTranslator = ReturnType<typeof useTranslations<'automationRuns.trace'>>

const targetIdLabels = {
  managed: 'targetDeviceId',
  external: 'targetDeviceId',
  'virtual-machine': 'targetMachineId',
  'container-workspace': 'targetWorkspaceId',
  container: 'targetContainer'
} as const satisfies Record<NonNullable<AutomationRun['targetKind']>, string>

/** The trigger of a run, or the draft label when it tested unsaved editor changes. */
const runSourceLabel = (t: TraceTranslator, run: { trigger: string; draft?: boolean }) =>
  run.draft ? t('draftTrigger') : t('trigger', { trigger: run.trigger })

/** Whether the last step of a run is a command that has no result: Rebroid stopped waiting, the command did not stop. */
const leftCommandRunning = ({ events, hasLoadedEvents }: ReturnType<typeof useWorkflowRunUpdates>['feed']) => {
  if (!hasLoadedEvents) return false
  const step = events.findLast(({ type }) => type.startsWith('step.'))
  return step?.type === 'step.started' && step.data.uses === containerCommandUses
}

const runDuration = (format: ReturnType<typeof useFormatters>, start: string | null, end: string | null) => {
  const ms = elapsedMs(start, end)
  return ms === null ? '—' : format.duration(ms)
}

export function AutomationRunTrace({
  run,
  machines = [],
  showTargetId,
  refresh
}: {
  run: AutomationRun
  /** Those that the account can see, for the names of the machines of its child runs. */
  machines?: readonly WorkflowMachine[]
  showTargetId: boolean
  refresh: () => Promise<unknown>
}) {
  const t = useTranslations('automationRuns.trace')
  const stepLabel = useWorkflowStepLabel()
  const failureText = useRunFailureText()
  const format = useFormatters()
  const [tab, setTab] = useState('summary')
  const [ocrStep, setOcrStep] = useState<{ stepId: string; path?: string | null }>()
  const [jumpToFailure, setJumpToFailure] = useState(false)
  // Events are the only record of a step that a run left without a result.
  const mayHaveLeftCommand = run.targetKind === 'container' && (run.status === 'canceled' || run.status === 'failed')
  const updates = useWorkflowRunUpdates(run, tab === 'events' || mayHaveLeftCommand, refresh)
  const { feed, active, cleaningUp, stopping } = updates
  const stopRun = useStopRun(updates, t('stop'))
  const failureIndex = run.stepResults.findIndex(step => step.status === 'failed')
  const failedStep = run.stepResults[failureIndex]
  const authorizationFailure = useRunAuthorizationFailure(run.failureCode, run.targetKind, run.error)
  const clearStepFocus = useCallback(() => setJumpToFailure(false), [])
  const showFailedStep = () => {
    setJumpToFailure(true)
    setTab('steps')
  }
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
        actions={
          active ? (
            <PageBarAction
              place='heading'
              icon={IconPlayerStop}
              label={stopRun.label}
              pending={stopping}
              onClick={stopRun.onStop}
            >
              <MutationButton
                animate
                variant='secondary'
                size='sm'
                pending={stopping}
                pendingLabel={t('stopping')}
                onClick={stopRun.onStop}
              >
                <IconPlayerStop className='size-4' /> {stopRun.label}
              </MutationButton>
            </PageBarAction>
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
            cleaningUp={cleaningUp}
            streamError={feed.streamError}
          />
        ) : null}
        {mayHaveLeftCommand && leftCommandRunning(feed) ? <Notice tone='warning'>{t('commandMayRun')}</Notice> : null}
        {run.status === 'failed' ? (
          <Notice
            tone='danger'
            title={authorizationFailure?.title ?? t('failed')}
            description={
              authorizationFailure?.description ?? failureText(failedStep?.error ?? run.error, run.startedAt)
            }
            actions={
              failedStep ? (
                <PageBarAction
                  place='section'
                  icon={IconAlertTriangle}
                  label={t('failedStepShort')}
                  name={t('viewFailedStep')}
                  onClick={showFailedStep}
                >
                  <Button
                    type='button'
                    variant='secondary'
                    size='sm'
                    onClick={showFailedStep}
                  >
                    {t('viewFailedStep')}
                  </Button>
                </PageBarAction>
              ) : undefined
            }
          >
            {failedStep ? (
              <p>{t('failedStep', { number: failureIndex + 1, label: stepLabel(failedStep.uses) })}</p>
            ) : null}
          </Notice>
        ) : null}
        <RunChildren
          run={run}
          machines={machines}
        />
        <CreatedInRunList created={run.created} />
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
            ...(showTargetId && run.targetKind && run.targetDeviceId
              ? [
                  {
                    label: t(`fields.${targetIdLabels[run.targetKind]}`),
                    value: run.targetDeviceId,
                    copyValue: run.targetDeviceId,
                    code: true
                  }
                ]
              : []),
            ...(run.targetContainerId
              ? [
                  {
                    label: t('fields.targetContainerId'),
                    value: run.targetContainerId,
                    copyValue: run.targetContainerId,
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
      {stopRun.dialog}
    </TabsRoot>
  )
}
