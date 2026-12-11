'use client'

import { useMemo, useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Disclosure, DisclosureSummary, DisclosureChevron } from '@/components/ui/disclosure'
import { Notice } from '@/components/ui/notice'
import { cn } from '@/lib/utils'
import { isActiveRunStatus } from '@/shared/model/automation-run-status'
import { workflowAuthorizationFailure, workflowRunFailureMessage } from '@/shared/model/failures/workflow-failure'
import { WorkflowOcrExchangeDetails } from '@/shared/ui/automation/workflow-ocr-exchange-details'
import { DateTimeValue } from '@/shared/ui/date-time-value'
import { JsonViewer } from '@/shared/ui/json-viewer'
import { StateView } from '@/shared/ui/state-view'
import { VirtualCardGrid, virtualCardGridThreshold } from '@/shared/ui/virtual-card-grid'
import type { useAutomationRunEvents } from './use-automation-run-events'
import type { AutomationRun, AutomationRunEvent } from '@/shared/contracts/automation'

const eventMarkerColor = (type: AutomationRunEvent['type']) => {
  if (type.endsWith('.failed') || type === 'ai.guardrail.triggered') return 'bg-danger'
  if (type === 'run.completed' || type === 'step.completed' || type === 'ai.tool.completed') return 'bg-success'
  if (type === 'run.started' || type === 'step.started' || type.startsWith('ai.model')) return 'bg-primary'
  return 'bg-foreground-muted/55'
}

const textValue = (value: unknown) => (typeof value === 'string' ? value : '')

const eventLabel = (event: AutomationRunEvent) => {
  if (event.type === 'ai.tool.started') return `Using ${textValue(event.data.uses) || event.message}`
  if (event.type === 'ai.tool.arguments') return `Prepared ${textValue(event.data.uses) || event.message}`
  if (event.type === 'ai.tool.completed') return `Completed ${textValue(event.data.uses) || 'tool action'}`
  if (event.type === 'step.started') return event.stepId ? `Step ${event.stepId}` : event.message
  return event.message || event.type
}

const RunEventDetails = ({
  event,
  authorizationFailure
}: {
  event: AutomationRunEvent
  authorizationFailure?: { description: ReactNode }
}) => {
  if (authorizationFailure) {
    return (
      <div className='grid gap-1 text-sm text-foreground-muted'>
        <p>{authorizationFailure.description}</p>
        {typeof event.data.requestId === 'string' ? (
          <p className='text-xs'>
            Request ID <code className='break-all'>{event.data.requestId}</code>
          </p>
        ) : null}
      </div>
    )
  }
  if (event.type === 'vision.ocr.exchange') return <WorkflowOcrExchangeDetails data={event.data} />
  if (!Object.keys(event.data).length) return null
  return (
    <JsonViewer
      value={event.data}
      title='Event data'
    />
  )
}

const ExpandableRunEvent = ({
  event,
  startedAt,
  open,
  onToggle
}: {
  event: AutomationRunEvent
  startedAt: string | null
  open: boolean
  onToggle: (id: string, open: boolean) => void
}) => {
  const failed = event.type === 'run.failed'
  const authorizationFailure = failed ? workflowAuthorizationFailure(event.data.code) : undefined
  const label =
    authorizationFailure?.title ?? (failed ? workflowRunFailureMessage(event.message, startedAt) : eventLabel(event))
  return (
    <Disclosure
      className='group border-b border-surface-border/50'
      open={open}
    >
      <DisclosureSummary
        className='flex cursor-pointer items-start gap-2 rounded-control px-2 py-2 text-sm hover:bg-control/35 focus-visible:outline-ring'
        onClick={click => {
          // Scrolling can unmount this event before the browser delivers a native toggle event.
          click.preventDefault()
          onToggle(event.id, !open)
        }}
      >
        <DisclosureChevron
          direction='right'
          className='mt-0.5 size-4 shrink-0'
        />
        <span
          className={cn('mt-1.5 size-2 shrink-0 rounded-full', eventMarkerColor(event.type))}
          aria-hidden
        />
        <span className='min-w-0 flex-1 [overflow-wrap:anywhere]'>{label}</span>
        <span className='hidden shrink-0 sm:inline'>
          <DateTimeValue
            value={event.createdAt}
            compact
            showSeconds
          />
        </span>
      </DisclosureSummary>
      {open ? (
        <div className='grid gap-2 px-4 pb-3'>
          <div className='flex flex-wrap items-center gap-2 text-xs text-foreground-muted'>
            <code>{event.type}</code>
            {event.stepId ? <span>Step {event.stepId}</span> : null}
            <span className='sm:hidden'>
              <DateTimeValue
                value={event.createdAt}
                compact
                showSeconds
              />
            </span>
          </div>
          <RunEventDetails
            event={event}
            authorizationFailure={authorizationFailure}
          />
        </div>
      ) : null}
    </Disclosure>
  )
}

export function AutomationRunEventsPanel({
  run,
  feed,
  ocrStep,
  onClearOcrStep
}: {
  run: Pick<AutomationRun, 'id' | 'startedAt'>
  feed: ReturnType<typeof useAutomationRunEvents>
  ocrStep?: { stepId: string; path?: string | null }
  onClearOcrStep?: () => void
}) {
  const { events, status, streamError, hasLoadedEvents } = feed
  const [openEvents, setOpenEvents] = useState<ReadonlySet<string>>(() => new Set())
  const visibleEvents = useMemo(
    () =>
      events.filter(event => {
        if (ocrStep) {
          return (
            event.type === 'vision.ocr.exchange' &&
            event.stepId === ocrStep.stepId &&
            (!ocrStep.path || event.data.path === ocrStep.path)
          )
        }
        return event.type !== 'heartbeat'
      }),
    [events, ocrStep]
  )

  const active = isActiveRunStatus(status)
  const waitingForEvents = !hasLoadedEvents || active
  const emptyEventTitle = ocrStep ? 'No OCR exchange recorded' : 'No recorded events'
  const emptyEventDescription = ocrStep ? undefined : 'Use Summary to inspect the run outcome.'
  const windowed = visibleEvents.length > virtualCardGridThreshold
  const renderEvent = (event: AutomationRunEvent) => (
    <ExpandableRunEvent
      key={event.id}
      event={event}
      startedAt={run.startedAt}
      open={openEvents.has(event.id)}
      onToggle={(id, open) => {
        setOpenEvents(current => {
          if (current.has(id) === open) return current
          const next = new Set(current)
          if (open) next.add(id)
          else next.delete(id)
          return next
        })
      }}
    />
  )

  return (
    <div className='grid min-h-0'>
      {ocrStep ? (
        <div className='flex flex-wrap items-center justify-between gap-2 pb-2'>
          <span className='text-sm font-medium'>OCR events for {ocrStep.stepId}</span>
          <Button
            variant='ghost'
            size='sm'
            onClick={onClearOcrStep}
          >
            Show all events
          </Button>
        </div>
      ) : null}
      <div
        role='log'
        aria-label={`Events for run ${run.id.slice(0, 8)}`}
        aria-live={windowed ? 'off' : 'polite'}
        className='grid min-w-0'
      >
        {!streamError && visibleEvents.length === 0 ? (
          <StateView
            scope='section'
            kind={waitingForEvents ? 'loading' : 'empty'}
            artwork='activity'
            title={waitingForEvents ? 'Waiting for events' : emptyEventTitle}
            description={active ? 'Events will appear as the workflow runs.' : emptyEventDescription}
          />
        ) : null}
        {windowed ? (
          <VirtualCardGrid
            items={visibleEvents}
            renderItem={renderEvent}
            label='Workflow events'
            resetKey={JSON.stringify([run.id, ocrStep?.stepId, ocrStep?.path])}
            estimatedRowHeight={48}
          />
        ) : (
          visibleEvents.map(renderEvent)
        )}
        {streamError ? (
          <Notice
            tone='warning'
            description={streamError}
          />
        ) : null}
      </div>
      {windowed ? (
        <span
          className='sr-only'
          role='status'
        >
          {visibleEvents.length} recorded events
        </span>
      ) : null}
    </div>
  )
}
