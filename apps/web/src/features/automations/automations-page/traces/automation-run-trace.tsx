'use client'

import { useCallback, useState } from 'react'
import { IconFileText, IconListCheck, IconListDetails, IconPlayerStop } from '@tabler/icons-react'
import { Button } from '@/components/ui/button'
import { MutationButton } from '@/components/ui/mutation-button'
import { Notice } from '@/components/ui/notice'
import { TabsList, TabsPanel, TabsRoot, TabsTrigger } from '@/components/ui/tabs'
import { workflowAuthorizationFailure, workflowRunFailureMessage } from '@/shared/model/failures/workflow-failure'
import { workflowRunStepLabel } from '@/shared/model/workflow-action-presentation'
import { runTriggerLabel } from '@/shared/model/workflow-run-draft'
import { AutomationRunEventsPanel } from '@/shared/ui/automation/automation-run-live-events'
import { useWorkflowRunUpdates } from '@/shared/ui/automation/use-workflow-run-updates'
import { WorkflowRunProgress } from '@/shared/ui/automation/workflow-run-progress'
import { WorkflowRunSummaryPanel } from '@/shared/ui/automation/workflow-run-summary-panel'
import { DateTimeValue } from '@/shared/ui/date-time-value'
import { AutomationRunSteps, elapsed } from './automation-run-steps'
import type { AutomationRun } from '@/shared/contracts/automation'

const triggerLabels = { manual: 'Manual', schedule: 'Scheduled', webhook: 'Webhook', api: 'API' } as const
export function AutomationRunTrace({
  run,
  showTargetId,
  refresh
}: {
  run: AutomationRun
  showTargetId: boolean
  refresh: () => Promise<unknown>
}) {
  const [tab, setTab] = useState('summary')
  const [ocrStep, setOcrStep] = useState<{ stepId: string; path?: string | null }>()
  const [jumpToFailure, setJumpToFailure] = useState(false)
  const { feed, active, stopping, stop, stopError } = useWorkflowRunUpdates(run, tab === 'events', refresh)
  const failureIndex = run.stepResults.findIndex(step => step.status === 'failed')
  const failedStep = run.stepResults[failureIndex]
  const authorizationFailure = workflowAuthorizationFailure(run.failureCode)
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
        ariaLabel='Run details'
        variant='resource'
        actions={
          active ? (
            <MutationButton
              animate
              variant='secondary'
              size='sm'
              pending={stopping}
              pendingLabel='Stopping…'
              onClick={() => void stop()}
            >
              <IconPlayerStop className='size-4' /> Stop run
            </MutationButton>
          ) : undefined
        }
      >
        <TabsTrigger
          value='summary'
          icon={<IconFileText className='size-4' />}
        >
          Summary
        </TabsTrigger>
        <TabsTrigger
          value='steps'
          icon={<IconListCheck className='size-4' />}
        >
          Steps
        </TabsTrigger>
        <TabsTrigger
          value='events'
          icon={<IconListDetails className='size-4' />}
        >
          Events
        </TabsTrigger>
      </TabsList>
      {stopError ? (
        <Notice
          tone='danger'
          title='Could not stop the run'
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
            title={authorizationFailure?.title ?? 'Workflow run failed'}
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
                  View failed step
                </Button>
              ) : undefined
            }
          >
            {failedStep ? (
              <p>
                Failed step {failureIndex + 1} · {workflowRunStepLabel(failedStep.uses)}
              </p>
            ) : null}
          </Notice>
        ) : null}
        <WorkflowRunSummaryPanel
          fields={[
            { label: 'Run ID', value: run.id, copyValue: run.id, code: true },
            ...(run.failureRequestId
              ? [{ label: 'Request ID', value: run.failureRequestId, copyValue: run.failureRequestId, code: true }]
              : []),
            ...(showTargetId
              ? [
                  {
                    label: 'Target device ID',
                    value: run.targetDeviceId,
                    copyValue: run.targetDeviceId,
                    code: true
                  }
                ]
              : []),
            ...(run.targetKind === 'external'
              ? []
              : [
                  {
                    label: 'Profile',
                    value: run.targetProfileMode === 'temporary' ? 'Temporary' : (run.targetProfileName ?? 'Default')
                  }
                ]),
            { label: 'Trigger', value: runTriggerLabel(run, triggerLabels) },
            {
              label: 'Created',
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
              label: 'Started',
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
              label: 'Finished',
              value: (
                <DateTimeValue
                  value={run.completedAt}
                  className='text-sm text-foreground'
                  compact
                  showSeconds
                />
              )
            },
            { label: 'Duration', value: elapsed(run.startedAt, run.completedAt) }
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
