'use client'

import { useEffect, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { FormField } from '@/components/ui/form-field'
import { Notice } from '@/components/ui/notice'
import { SingleSelectCombobox } from '@/components/ui/single-select-combobox'
import { toast } from '@/hooks/use-toast'
import { workflowTraceHref } from '@/shared/model/workflow-trace-href'
import { DateTimeValue } from '@/shared/ui/date-time-value'
import { ResourceLink } from '@/shared/ui/resource-link'
import { ScheduleValue } from '@/shared/ui/schedule/schedule-value'
import { deliveryStatusLabels } from '../../pages/webhooks/editor-grids'
import { CreateWebhookDialog, RemoveListener } from '../../pages/webhooks/endpoint-actions'
import { WebhookListenerDialog } from '../../pages/webhooks/listener-dialog'
import { webhookHref } from '../../pages/webhooks/webhook-href'
import { useWebhookStatusTime, webhookStatus } from '../../pages/webhooks/webhook-status'
import { getScheduleCron } from '../triggers/automation-trigger-utils'
import { AutomationTriggersPage, useInlineScheduleActions } from '../triggers/automation-triggers-page'
import type { WorkflowStarts } from './types'
import type { ActionResult } from '@/shared/actions/action-result'
import type { Automation, AutomationOption } from '@/shared/contracts/automation'
import type { WebhookEndpoint } from '@/shared/contracts/webhooks'

export function WorkflowStartSection({
  workflow,
  starts,
  canRun,
  dirty
}: {
  workflow: Automation
  starts: ActionResult<WorkflowStarts>
  canRun: boolean
  dirty: boolean
}) {
  const router = useRouter()
  if (!starts.ok)
    return (
      <Notice
        tone='warning'
        title='Could not load workflow triggers and latest run'
      >
        <Button
          variant='outline'
          onClick={() => router.refresh()}
        >
          Retry
        </Button>
      </Notice>
    )
  const data = starts.data
  const option: AutomationOption = {
    id: workflow.id,
    name: workflow.name,
    description: workflow.description,
    tags: workflow.tags,
    inputRevision: workflow.inputRevision,
    configuredSecrets: workflow.configuredSecrets,
    inputs: workflow.definition.spec.inputs,
    topLevelStepCount: workflow.definition.spec.steps.length
  }
  return (
    <AutomationTriggersPage
      targetApps={data.targets}
      initialApplications={data.targets}
      initialAutomations={[option]}
      triggersPage={{
        items: data.schedules,
        total: data.schedules.length,
        page: 1,
        pageSize: 20,
        facets: { tags: [], targetDeviceIds: [] }
      }}
      gridQuery={{}}
      inline={
        <WorkflowStartSummary
          data={data}
          workflow={option}
          canRun={canRun}
          dirty={dirty}
        />
      }
    />
  )
}

export function WorkflowStartSummary({
  data,
  workflow,
  canRun,
  dirty
}: {
  data: WorkflowStarts
  workflow: AutomationOption
  canRun: boolean
  dirty: boolean
}) {
  const actions = useInlineScheduleActions()
  const [adding, setAdding] = useState(false)
  const [endpointId, setEndpointId] = useState('')
  const [createdEndpoint, setCreatedEndpoint] = useState<Pick<WebhookEndpoint, 'id' | 'name'>>()
  const [expanded, setExpanded] = useState(false)
  const reviewListener = useSearchParams()?.get('reviewListener')
  const [linked, setLinked] = useState(false)
  useEffect(() => {
    const reveal = () => {
      const hash = window.location.hash
      if (hash.startsWith('#schedule-') || hash.startsWith('#listener-')) {
        setLinked(true)
        requestAnimationFrame(() => document.getElementById(hash.slice(1))?.scrollIntoView())
      }
    }
    reveal()
    window.addEventListener('hashchange', reveal)
    return () => window.removeEventListener('hashchange', reveal)
  }, [])
  const now = useWebhookStatusTime(data.endpoints)
  const { latest, targets } = data
  const targetName = (id: string) => targets.find(item => item.id === id)?.name ?? id
  const source = data.schedules.find(item => item.id === latest?.automationTriggerId)
  const sourceWebhook = data.deliveries.find(delivery =>
    delivery.outcomes.some(outcome => outcome.runId === latest?.id)
  )
  const endpoints =
    createdEndpoint && !data.endpoints.some(item => item.id === createdEndpoint.id)
      ? [...data.endpoints, createdEndpoint]
      : data.endpoints
  const selectedEndpoint = endpoints.find(endpoint => endpoint.id === endpointId)
  const listenerProps = {
    workflows: [workflow],
    fixedWorkflow: workflow,
    targets,
    canStart: data.canStart,
    canSwitchProfile: data.canSwitchProfile
  }
  const rows = [
    ...data.schedules.map(schedule => (
      <li
        id={'schedule-' + schedule.id}
        key={'schedule-' + schedule.id}
        className='grid min-w-0 gap-1 py-3'
      >
        <div className='flex flex-wrap items-baseline gap-x-3'>
          <strong>{schedule.name}</strong>
          <span>{schedule.enabled ? 'Enabled' : 'Paused'}</span>
        </div>
        <div className='flex flex-wrap gap-x-2 text-sm text-foreground-muted'>
          <ScheduleValue
            expression={getScheduleCron(schedule)}
            className='flex items-baseline gap-1'
          />{' '}
          <span>
            {data.schedulerTimeZone ?? 'Scheduler time'} · {targetName(schedule.targetDeviceId)}
          </span>
        </div>
        {schedule.enabled && schedule.nextRunAt && (
          <span className='text-sm'>
            Next occurrence{' '}
            <DateTimeValue
              value={schedule.nextRunAt}
              compact
            />{' '}
            <span className='text-xs text-foreground-muted'>(local time)</span>
          </span>
        )}
        <div className='flex flex-wrap gap-1'>
          <Button
            size='sm'
            variant='secondary'
            disabled={actions.busy}
            onClick={() => actions.edit(schedule)}
          >
            Edit schedule
          </Button>
          <Button
            size='sm'
            variant='ghost'
            disabled={actions.busy}
            onClick={() => void actions.toggle(schedule, !schedule.enabled)}
          >
            {schedule.enabled ? 'Pause schedule' : 'Resume schedule'}
          </Button>
          <Button
            size='sm'
            variant='danger-ghost'
            disabled={actions.busy}
            onClick={() => actions.remove(schedule)}
          >
            Remove schedule
          </Button>
        </div>
      </li>
    )),
    ...data.endpoints.flatMap(endpoint =>
      endpoint.listeners.map(listener => {
        const delivery = data.deliveries.find(item => item.outcomes.some(outcome => outcome.listenerId === listener.id))
        const outcome = delivery?.outcomes.find(item => item.listenerId === listener.id)
        return (
          <li
            id={'listener-' + listener.id}
            key={listener.id}
            className='grid min-w-0 gap-1 py-3'
          >
            <div className='flex flex-wrap items-baseline gap-x-3'>
              <strong>{endpoint.name}</strong>
              <span>{webhookStatus(endpoint, now)}</span>
            </div>
            <span className='text-sm text-foreground-muted'>
              Incoming webhook · {targetName(listener.targetDeviceId)}
            </span>
            {Object.entries(listener.mappings).map(([key, path]) => (
              <span
                className='break-all text-sm'
                key={key}
              >
                {key} ← {path}
              </span>
            ))}
            {delivery && outcome && (
              <span className='text-sm'>
                Latest delivery · {deliveryStatusLabels[outcome.status]} ·{' '}
                <DateTimeValue
                  compact
                  value={delivery.createdAt}
                />
              </span>
            )}
            {listener.needsReview && (
              <span className='text-sm text-warning'>Workflow changed. Review inputs before the next delivery.</span>
            )}
            <div className='flex flex-wrap items-center gap-2'>
              {canRun && (
                <WebhookListenerDialog
                  {...listenerProps}
                  review
                  openInitially={reviewListener === listener.id}
                  endpointId={endpoint.id}
                  listener={listener}
                />
              )}
              <RemoveListener
                endpointId={endpoint.id}
                listenerId={listener.id}
                name={workflow.name}
                label='Remove from this workflow'
              />
              <ResourceLink href={webhookHref(endpoint.id)}>Manage shared webhook</ResourceLink>
            </div>
          </li>
        )
      })
    )
  ]
  return (
    <section
      aria-label='Workflow activity'
      className='mb-4 grid min-w-0 gap-3 border-b border-surface-border pb-4'
    >
      <div className='grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1'>
        <h2 className='font-medium'>When it runs</h2>
        <Button
          size='sm'
          variant='secondary'
          aria-expanded={adding}
          onClick={() => setAdding(!adding)}
        >
          Add trigger
        </Button>
        {rows.length === 0 && (
          <p className='col-span-full text-sm text-foreground-muted'>
            {canRun
              ? 'Add a schedule or webhook to start this workflow automatically.'
              : 'Add a schedule to start this workflow automatically.'}
          </p>
        )}
      </div>
      {adding && (
        <div className='grid justify-items-start gap-3 rounded-control bg-surface-band p-3'>
          {dirty && <p className='text-sm'>Triggers use the saved workflow. Your step edits stay in the editor.</p>}
          <div className='flex flex-wrap gap-2'>
            <Button
              size='sm'
              variant='outline'
              onClick={() => {
                setAdding(false)
                actions.create()
              }}
            >
              Schedule
            </Button>
            {canRun && (
              <WebhookListenerDialog
                {...listenerProps}
                endpointId={selectedEndpoint?.id ?? ''}
                endpointName={selectedEndpoint?.name}
                endpointPicker={
                  <div className='grid justify-items-start gap-2'>
                    {endpoints.length > 0 && (
                      <FormField
                        layout='vertical'
                        label='Webhook endpoint'
                        required
                      >
                        <SingleSelectCombobox
                          value={endpointId}
                          onValueChange={setEndpointId}
                          options={endpoints.map(item => ({ value: item.id, label: item.name }))}
                          placeholder='Choose a webhook'
                        />
                      </FormField>
                    )}
                    <CreateWebhookDialog
                      onCreated={endpoint => {
                        setCreatedEndpoint({ id: endpoint.id, name: endpoint.name })
                        setEndpointId(endpoint.id)
                      }}
                    />
                  </div>
                }
                onAdded={() => {
                  setAdding(false)
                  setEndpointId('')
                  setExpanded(true)
                  toast({ title: 'Webhook trigger added', variant: 'success' })
                }}
              />
            )}
          </div>
        </div>
      )}
      {reviewListener &&
        !data.endpoints.some(endpoint => endpoint.listeners.some(listener => listener.id === reviewListener)) && (
          <Notice>The webhook connection has been removed.</Notice>
        )}
      {rows.length > 0 && (
        <>
          <ul className='divide-y divide-surface-border'>
            {expanded || linked || reviewListener ? rows : rows.slice(0, 3)}
          </ul>
          {rows.length > 3 && !linked && !reviewListener && (
            <Button
              size='sm'
              variant='ghost'
              className='justify-self-start'
              aria-expanded={expanded}
              onClick={() => setExpanded(!expanded)}
            >
              {expanded ? 'Show fewer triggers' : `Show all ${rows.length} triggers`}
            </Button>
          )}
        </>
      )}
      <div className='flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-sm'>
        <h2 className='font-medium'>Latest run</h2>
        {latest ? (
          <>
            <ResourceLink href={workflowTraceHref(workflow.id, latest.id)}>
              {latest.status}
              {data.failedStep ? ' at ' + data.failedStep : ''}
            </ResourceLink>
            <span>
              {source?.name ?? sourceWebhook?.endpointName ?? latest.trigger} · {targetName(latest.targetDeviceId)}
            </span>
            <DateTimeValue
              compact
              value={latest.createdAt}
            />
          </>
        ) : (
          <span className='text-foreground-muted'>No runs yet</span>
        )}
        {(latest || data.deliveries.length > 0) && (
          <ResourceLink href={workflowTraceHref(workflow.id)}>Run history</ResourceLink>
        )}
      </div>
    </section>
  )
}
