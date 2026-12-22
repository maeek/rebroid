'use client'

import { useState } from 'react'
import type { ReactNode } from 'react'
import { IconChevronDown, IconChevronUp, IconX } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { useFormatters } from '@/lib/use-formatters'
import {
  auditActionLabel,
  auditActorLabel,
  auditTargetLabel,
  auditValueLabel
} from '@/shared/model/audit-event-presentation'
import { workflowMachineHref } from '@/shared/ui/automation/workflow-machine'
import { DateTimeValue } from '@/shared/ui/date-time-value'
import { DetailFieldRow } from '@/shared/ui/detail-fields'
import { JsonViewer } from '@/shared/ui/json-viewer'
import { ResourceLink } from '@/shared/ui/resource-link'
import { useAuditMessages } from '../use-audit-messages'
import {
  activityEventDataFields,
  activityEventSummary,
  activityVirtualMachine,
  activityWorkflowName
} from './activity-event-presentation'
import type { AuditEvent } from '@/shared/contracts/audit'

export type ActivityEventNavigation = {
  index: number
  total: number
  onPrevious?: () => void
  onNext?: () => void
}

const Muted = ({ children }: { children: ReactNode }) => <span className='text-foreground-muted'>{children}</span>

const RecordedData = ({ details }: { details: AuditEvent['details'] }) => {
  const t = useTranslations('settingsActivity.detail')
  const formatters = useFormatters()
  const [view, setView] = useState<'fields' | 'json'>('fields')
  const fields = activityEventDataFields(details, formatters)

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
          {t('recordedData')}
        </h3>
        {fields.length ? (
          <SegmentedControl
            aria-label={t('recordedDataView')}
            value={view}
            onValueChange={setView}
            options={[
              { value: 'fields', label: t('fields') },
              { value: 'json', label: t('json') }
            ]}
          />
        ) : null}
      </div>
      {fields.length ? null : <p className='text-sm text-foreground-muted'>{t('nothingRecorded')}</p>}
      {fields.length && view === 'json' ? (
        <JsonViewer
          title={t('eventData')}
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
  const t = useTranslations('settingsActivity')
  const audit = useAuditMessages()
  const summary = activityEventSummary(event, { t, audit })
  const target = auditTargetLabel(event, audit)
  const actor = auditActorLabel(event, audit)
  const resourceType = event.resourceType ? auditValueLabel(event.resourceType, audit) : null
  const machine = activityVirtualMachine(event)
  const workflowName = activityWorkflowName(event)
  const hasTarget = Boolean(event.resourceType || event.resourceId || event.resourceLabel)

  return (
    <div className='grid min-h-0 grid-rows-[auto_minmax(0,1fr)]'>
      <div className='flex items-center gap-1 border-b border-surface-border/60 py-1.5 pr-2 pl-4'>
        <span className='flex-1 text-xs text-foreground-muted touch:text-sm'>
          {navigation
            ? t('detail.position', { id: event.id, position: navigation.index + 1, total: navigation.total })
            : t('detail.eventNumber', { id: event.id })}
        </span>
        {navigation ? (
          <>
            <Button
              variant='ghost'
              size='icon-sm'
              aria-label={t('detail.previous')}
              disabled={!navigation.onPrevious}
              onClick={navigation.onPrevious}
            >
              <IconChevronUp />
            </Button>
            <Button
              variant='ghost'
              size='icon-sm'
              aria-label={t('detail.next')}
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
          aria-label={t('detail.close')}
          onClick={onClose}
        >
          <IconX />
        </Button>
      </div>

      <div className='grid min-w-0 content-start gap-5 overflow-y-auto overscroll-contain p-4 pb-[max(1rem,env(safe-area-inset-bottom))]'>
        <div className='grid min-w-0 justify-items-start gap-2'>
          <Badge variant={event.outcome === 'failure' ? 'danger' : 'success'}>
            {auditValueLabel(event.outcome, audit)}
          </Badge>
          {renderTitle(auditActionLabel(event.action, audit))}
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
          <DetailFieldRow
            layout='columns'
            label={t('detail.action')}
            code
            copyValue={event.action}
          >
            {event.action}
          </DetailFieldRow>
          <DetailFieldRow
            layout='columns'
            label={t('detail.category')}
          >
            {auditValueLabel(event.category, audit)}
          </DetailFieldRow>
          <DetailFieldRow
            layout='columns'
            label={t('detail.actor')}
            copyValue={event.actorUserId ?? undefined}
          >
            {actor}
            {event.actorUserId && event.actorUserId !== actor ? (
              <Muted>
                {' · '}
                <span className='font-mono'>{event.actorUserId}</span>
              </Muted>
            ) : null}
          </DetailFieldRow>
          {hasTarget ? (
            <DetailFieldRow
              layout='columns'
              label={t('detail.target')}
            >
              {target}
              {resourceType && resourceType.toLowerCase() !== target.toLowerCase() ? (
                <Muted>
                  {' · '}
                  {resourceType}
                </Muted>
              ) : null}
            </DetailFieldRow>
          ) : null}
          {machine ? (
            <DetailFieldRow
              layout='columns'
              label={t('detail.machine')}
            >
              <ResourceLink href={workflowMachineHref(machine)}>{machine.name}</ResourceLink>
            </DetailFieldRow>
          ) : null}
          {workflowName ? (
            <DetailFieldRow
              layout='columns'
              label={t('detail.workflow')}
            >
              {workflowName}
            </DetailFieldRow>
          ) : null}
          {event.resourceId ? (
            <DetailFieldRow
              layout='columns'
              label={t('detail.resourceId')}
              code
              copyValue={event.resourceId}
            >
              {event.resourceId}
            </DetailFieldRow>
          ) : null}
          {event.sourceIp ? (
            <DetailFieldRow
              layout='columns'
              label={t('detail.sourceIp')}
              code
              copyValue={event.sourceIp}
            >
              {event.sourceIp}
            </DetailFieldRow>
          ) : null}
          {event.userAgent ? (
            <DetailFieldRow
              layout='columns'
              label={t('detail.userAgent')}
            >
              {event.userAgent}
            </DetailFieldRow>
          ) : null}
        </dl>

        <RecordedData details={event.details} />
      </div>
    </div>
  )
}
