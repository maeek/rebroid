'use client'

import { useMemo, useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { Disclosure, DisclosureSummary, DisclosureChevron } from '@/components/ui/disclosure'
import { Notice } from '@/components/ui/notice'
import { useWorkflowStepLabel } from '@/i18n/catalog'
import { cn } from '@/lib/utils'
import { isActiveRunStatus } from '@/shared/model/automation-run-status'
import { WorkflowOcrExchangeDetails } from '@/shared/ui/automation/workflow-ocr-exchange-details'
import { DateTimeValue } from '@/shared/ui/date-time-value'
import { JsonViewer } from '@/shared/ui/json-viewer'
import { StateView } from '@/shared/ui/state-view'
import { VirtualCardGrid, virtualCardGridThreshold } from '@/shared/ui/virtual-card-grid'
import { useRunAuthorizationFailure } from './use-run-authorization-failure'
import { useRunFailureText } from './use-run-failure-text'
import { preparationMessage } from './workflow-run-progress'
import type { useAutomationRunEvents } from './use-automation-run-events'
import type { AutomationRun, AutomationRunEvent } from '@/shared/contracts/automation'

const eventMarkerColor = (type: AutomationRunEvent['type']) => {
  if (type.endsWith('.failed') || type === 'ai.guardrail.triggered') return 'bg-danger'
  if (type === 'run.completed' || type === 'step.completed' || type === 'ai.tool.completed') return 'bg-success'
  if (type === 'run.started' || type === 'step.started' || type.startsWith('ai.model')) return 'bg-primary'
  return 'bg-foreground-muted/55'
}

const textValue = (value: unknown) => (typeof value === 'string' ? value : '')

const ocrLabel = (t: ReturnType<typeof useTranslations<'sharedUi.runEvents'>>, response: unknown) => {
  const { status, detectionCount } = { ...(response as { status?: unknown; detectionCount?: unknown } | undefined) }
  if (status === 'canceled') return t('ocrCanceled')
  if (status === 'available' && typeof detectionCount === 'number') return t('ocrReturned', { count: detectionCount })
  return status === 'failed' ? t('ocrFailed') : undefined
}

/** What an event says in the active language. Text a person or a model wrote stays as it is. */
const useEventLabel = () => {
  const t = useTranslations('sharedUi.runEvents')
  const tProgress = useTranslations('sharedUi.runProgress')
  const stepLabel = useWorkflowStepLabel()
  const fixedLabel = (event: AutomationRunEvent) => {
    const uses = textValue(event.data.uses)
    switch (event.type) {
      case 'run.queued':
        return t('queued')
      case 'run.preparing': {
        const phase = preparationMessage(event)
        return phase && tProgress(phase)
      }
      case 'run.started':
        return t('started')
      case 'run.completed':
        return t('completed')
      case 'run.canceled':
        return t('canceled')
      case 'step.started':
        return event.stepId ? t('step', { step: event.stepId }) : undefined
      case 'step.completed':
        return uses && uses !== 'debug.log' ? t('stepCompleted', { step: stepLabel(uses) }) : undefined
      case 'vision.ocr.exchange':
        return ocrLabel(t, event.data.response)
      case 'ai.model.started':
        return t('agentStarted')
      case 'ai.model.completed':
        return t('modelAnswered')
      case 'ai.perception.observed':
        return t('screenObserved')
      case 'ai.perception.summary':
        return t('screenDescribed')
      case 'ai.tool.started':
        return t('toolStarted', { tool: uses || event.message })
      case 'ai.tool.arguments':
        return t('toolPrepared', { tool: uses || event.message })
      case 'ai.tool.completed':
        return uses ? t('toolCompleted', { tool: uses }) : t('toolActionCompleted')
      default:
        return undefined
    }
  }
  return (event: AutomationRunEvent) => fixedLabel(event) ?? (event.message || event.type)
}

/** Events whose recorded text says more than their label. */
const eventsWithRecordedText = new Set<AutomationRunEvent['type']>(['step.completed', 'ai.perception.observed'])

const RunEventDetails = ({
  event,
  authorizationFailure
}: {
  event: AutomationRunEvent
  authorizationFailure?: { description: ReactNode }
}) => {
  const t = useTranslations('sharedUi.runEvents')
  if (authorizationFailure) {
    return (
      <div className='grid gap-1 text-sm text-foreground-muted'>
        <p>{authorizationFailure.description}</p>
        {typeof event.data.requestId === 'string' ? (
          <p className='text-xs'>
            {t.rich('requestId', {
              id: () => <code className='break-all'>{String(event.data.requestId)}</code>
            })}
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
      title={t('eventData')}
    />
  )
}

const ExpandableRunEvent = ({
  event,
  run,
  open,
  onToggle
}: {
  event: AutomationRunEvent
  run: Pick<AutomationRun, 'startedAt' | 'targetKind'>
  open: boolean
  onToggle: (id: string, open: boolean) => void
}) => {
  const t = useTranslations('sharedUi.runEvents')
  const eventLabel = useEventLabel()
  const failureText = useRunFailureText()
  const failed = event.type === 'run.failed'
  const authorizationFailure = useRunAuthorizationFailure(
    failed ? event.data.code : undefined,
    run.targetKind,
    event.message
  )
  const label =
    authorizationFailure?.title ??
    (failed || (event.type === 'step.failed' && event.message)
      ? failureText(event.message, run.startedAt)
      : eventLabel(event))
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
            {event.stepId ? <span>{t('step', { step: event.stepId })}</span> : null}
            <span className='sm:hidden'>
              <DateTimeValue
                value={event.createdAt}
                compact
                showSeconds
              />
            </span>
          </div>
          {eventsWithRecordedText.has(event.type) && event.message && event.message !== label ? (
            <p className='text-sm text-foreground-muted [overflow-wrap:anywhere]'>{event.message}</p>
          ) : null}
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
  run: Pick<AutomationRun, 'id' | 'startedAt' | 'targetKind'>
  feed: ReturnType<typeof useAutomationRunEvents>
  ocrStep?: { stepId: string; path?: string | null }
  onClearOcrStep?: () => void
}) {
  const t = useTranslations('sharedUi.runEvents')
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
  const emptyEventTitle = ocrStep ? t('emptyOcr') : t('empty')
  const emptyEventDescription = ocrStep ? undefined : t('emptyDescription')
  const windowed = visibleEvents.length > virtualCardGridThreshold
  const renderEvent = (event: AutomationRunEvent) => (
    <ExpandableRunEvent
      key={event.id}
      event={event}
      run={run}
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
          <span className='text-sm font-medium'>{t('ocrEventsFor', { step: ocrStep.stepId })}</span>
          <Button
            variant='ghost'
            size='sm'
            onClick={onClearOcrStep}
          >
            {t('showAll')}
          </Button>
        </div>
      ) : null}
      <div
        role='log'
        aria-label={t('log', { run: run.id.slice(0, 8) })}
        aria-live={windowed ? 'off' : 'polite'}
        className='grid min-w-0'
      >
        {!streamError && visibleEvents.length === 0 ? (
          <StateView
            scope='section'
            kind={waitingForEvents ? 'loading' : 'empty'}
            artwork='activity'
            title={waitingForEvents ? t('waiting') : emptyEventTitle}
            description={active ? t('waitingDescription') : emptyEventDescription}
          />
        ) : null}
        {windowed ? (
          <VirtualCardGrid
            items={visibleEvents}
            renderItem={renderEvent}
            label={t('list')}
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
          {t('count', { count: visibleEvents.length })}
        </span>
      ) : null}
    </div>
  )
}
