'use client'

import { useState } from 'react'
import type { ReactNode } from 'react'
import { IconChevronDown, IconChevronUp, IconX } from '@tabler/icons-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { CopyButton } from '@/components/ui/copy-button'
import { RowActions } from '@/components/ui/row-actions'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { cn } from '@/lib/utils'
import {
  auditActionLabel,
  auditActorLabel,
  auditTargetLabel,
  auditValueLabel
} from '@/shared/model/audit-event-presentation'
import { DateTimeValue } from '@/shared/ui/date-time-value'
import { JsonViewer } from '@/shared/ui/json-viewer'
import { activityEventDataFields, activityEventSummary } from './activity-event-presentation'
import type { AuditEvent } from '@/shared/contracts/audit'

export type ActivityEventNavigation = {
  index: number
  total: number
  onPrevious?: () => void
  onNext?: () => void
}

const Property = ({
  label,
  children,
  copyValue,
  code = false
}: {
  label: string
  children: ReactNode
  copyValue?: string
  code?: boolean
}) => (
  <div
    data-row-actions-scope
    className='group/detail col-span-2 grid grid-cols-subgrid items-start'
  >
    <dt className='flex min-h-6 min-w-0 items-center gap-1 text-xs font-medium text-foreground-muted touch:text-sm/5'>
      <span>{label}</span>
      {copyValue ? (
        <RowActions>
          <CopyButton
            iconOnly
            aria-label={`Copy ${label}`}
            value={copyValue}
            className='size-6 text-foreground-muted [&_svg]:size-3.5'
          />
        </RowActions>
      ) : null}
    </dt>
    <dd className={cn('min-w-0 text-sm leading-6 [overflow-wrap:anywhere] touch:text-base/6', code && 'font-mono')}>
      {children}
    </dd>
  </div>
)

const Muted = ({ children }: { children: ReactNode }) => <span className='text-foreground-muted'>{children}</span>

const RecordedData = ({ details }: { details: AuditEvent['details'] }) => {
  const [view, setView] = useState<'fields' | 'json'>('fields')
  const fields = activityEventDataFields(details)

  return (
    <section
      aria-labelledby='activity-event-data-heading'
      className='grid min-w-0 gap-3 border-t border-surface-border/60 pt-4'
    >
      <div className='flex min-h-8 items-center gap-3'>
        <h3
          id='activity-event-data-heading'
          className='flex-1 text-sm font-medium'
        >
          Recorded data
        </h3>
        {fields.length ? (
          <SegmentedControl
            aria-label='Recorded data view'
            value={view}
            onValueChange={setView}
            options={[
              { value: 'fields', label: 'Fields' },
              { value: 'json', label: 'JSON' }
            ]}
          />
        ) : null}
      </div>
      {fields.length ? null : (
        <p className='text-sm text-foreground-muted'>Nothing else was recorded for this event.</p>
      )}
      {fields.length && view === 'json' ? (
        <JsonViewer
          title='Event data'
          value={details}
        />
      ) : null}
      {fields.length && view !== 'json' ? (
        <dl className='grid min-w-0 grid-cols-[minmax(0,max-content)_minmax(6rem,1fr)] gap-x-4 gap-y-2 text-sm leading-6'>
          {fields.map(field => (
            <div
              key={field.key}
              className='col-span-2 grid grid-cols-subgrid'
            >
              <dt className='min-w-0 font-mono text-foreground-muted [overflow-wrap:anywhere]'>{field.key}</dt>
              <dd className='min-w-0 [overflow-wrap:anywhere]'>
                <span className='font-mono'>{field.value}</span>
                {field.hint ? <span className='ml-2 text-foreground-muted'>{field.hint}</span> : null}
              </dd>
            </div>
          ))}
        </dl>
      ) : null}
    </section>
  )
}

/** The full record of one audit event: what happened, who did it, to what, and what was recorded. */
export const ActivityEventDetail = ({
  event,
  navigation,
  actions,
  onClose,
  renderTitle = title => <h2 className='text-xl/7 font-medium'>{title}</h2>
}: {
  event: AuditEvent
  navigation?: ActivityEventNavigation
  actions?: ReactNode
  onClose: () => void
  renderTitle?: (title: string) => ReactNode
}) => {
  const summary = activityEventSummary(event)
  const target = auditTargetLabel(event)
  const actor = auditActorLabel(event)
  const hasTarget = Boolean(event.resourceType || event.resourceId || event.resourceLabel)

  return (
    <div className='grid min-h-0 grid-rows-[auto_minmax(0,1fr)]'>
      <div className='flex items-center gap-1 border-b border-surface-border/60 py-1.5 pr-2 pl-4'>
        <span className='flex-1 text-xs text-foreground-muted touch:text-sm'>
          Event {event.id}
          {navigation ? ` · ${navigation.index + 1} of ${navigation.total}` : null}
        </span>
        {navigation ? (
          <>
            <Button
              variant='ghost'
              size='icon-sm'
              aria-label='Previous event'
              disabled={!navigation.onPrevious}
              onClick={navigation.onPrevious}
            >
              <IconChevronUp />
            </Button>
            <Button
              variant='ghost'
              size='icon-sm'
              aria-label='Next event'
              disabled={!navigation.onNext}
              onClick={navigation.onNext}
            >
              <IconChevronDown />
            </Button>
          </>
        ) : null}
        <Button
          variant='ghost'
          size='icon-sm'
          aria-label='Close event details'
          onClick={onClose}
        >
          <IconX />
        </Button>
      </div>

      <div className='grid min-w-0 content-start gap-5 overflow-y-auto overscroll-contain p-4 pb-[max(1rem,env(safe-area-inset-bottom))]'>
        <div className='grid min-w-0 justify-items-start gap-2'>
          <Badge variant={event.outcome === 'failure' ? 'danger' : 'success'}>{auditValueLabel(event.outcome)}</Badge>
          {renderTitle(auditActionLabel(event.action))}
          {summary ? <p className='text-sm text-foreground-muted touch:text-base'>{summary}</p> : null}
          <DateTimeValue
            value={event.createdAt}
            compact
            showSeconds
            className='touch:text-sm'
          />
        </div>

        {actions ? <div className='flex flex-wrap gap-2'>{actions}</div> : null}

        <dl className='grid min-w-0 grid-cols-[minmax(6rem,max-content)_minmax(0,1fr)] gap-x-4 gap-y-2'>
          <Property
            label='Action'
            code
            copyValue={event.action}
          >
            {event.action}
          </Property>
          <Property label='Category'>{auditValueLabel(event.category)}</Property>
          <Property
            label='Actor'
            copyValue={event.actorUserId ?? undefined}
          >
            {actor}
            {event.actorUserId && event.actorUserId !== actor ? (
              <Muted>
                {' · '}
                <span className='font-mono'>{event.actorUserId}</span>
              </Muted>
            ) : null}
          </Property>
          {hasTarget ? (
            <Property label='Target'>
              {target}
              {event.resourceType && auditValueLabel(event.resourceType).toLowerCase() !== target.toLowerCase() ? (
                <Muted> · {auditValueLabel(event.resourceType)}</Muted>
              ) : null}
            </Property>
          ) : null}
          {event.resourceId ? (
            <Property
              label='Resource ID'
              code
              copyValue={event.resourceId}
            >
              {event.resourceId}
            </Property>
          ) : null}
          {event.sourceIp ? (
            <Property
              label='Source IP'
              code
              copyValue={event.sourceIp}
            >
              {event.sourceIp}
            </Property>
          ) : null}
          {event.userAgent ? <Property label='User agent'>{event.userAgent}</Property> : null}
        </dl>

        <RecordedData details={event.details} />
      </div>
    </div>
  )
}
