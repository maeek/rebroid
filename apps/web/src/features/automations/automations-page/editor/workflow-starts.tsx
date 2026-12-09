'use client'

import { useEffect, useId, useState } from 'react'
import { IconClock, IconDotsVertical, IconPlus, IconWebhook } from '@tabler/icons-react'
import { useRouter, useSearchParams } from 'next/navigation'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { Notice } from '@/components/ui/notice'
import { toast } from '@/hooks/use-toast'
import { DateTimeValue } from '@/shared/ui/date-time-value'
import { ResourceLink } from '@/shared/ui/resource-link'
import { ScheduleValue } from '@/shared/ui/schedule/schedule-value'
import { deliveryStatusLabels } from '../../pages/webhooks/editor-grids'
import { RemoveListener } from '../../pages/webhooks/endpoint-actions'
import { WebhookListenerDialog } from '../../pages/webhooks/listener-dialog'
import { webhookHref } from '../../pages/webhooks/webhook-href'
import { useWebhookStatusTime, webhookStatus } from '../../pages/webhooks/webhook-status'
import { getScheduleCron } from '../triggers/automation-trigger-utils'
import { AutomationTriggersPage, useInlineScheduleActions } from '../triggers/automation-triggers-page'
import { AddTriggerDialog } from './webhook-trigger-dialog'
import type { WorkflowStarts } from './types'
import type { ActionResult } from '@/shared/actions/action-result'
import type { Automation, AutomationOption } from '@/shared/contracts/automation'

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
  const [webhookOpen, setWebhookOpen] = useState(false)
  const [webhookKey, setWebhookKey] = useState(0)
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
  const headingId = useId()
  const now = useWebhookStatusTime(data.endpoints)
  const { targets } = data
  const targetName = (id: string) => targets.find(item => item.id === id)?.name ?? id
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
        className='grid min-w-0 grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-x-2.5 py-2.5'
      >
        <IconClock
          aria-hidden
          className='mt-0.5 size-4 text-foreground-muted'
        />
        <div className='grid min-w-0 gap-0.5'>
          <div className='flex min-w-0 flex-wrap items-baseline gap-x-2'>
            <button
              type='button'
              className='min-w-0 truncate text-left text-sm font-medium hover:underline focus-visible:underline focus-visible:outline-none disabled:no-underline'
              aria-label={`Edit schedule ${schedule.name}`}
              disabled={actions.busy}
              onClick={() => actions.edit(schedule)}
            >
              {schedule.name}
            </button>
            {!schedule.enabled && <span className='text-xs text-warning'>Paused</span>}
          </div>
          <div className='flex flex-wrap gap-x-1.5 text-xs text-foreground-muted'>
            <ScheduleValue
              expression={getScheduleCron(schedule)}
              className='flex items-baseline gap-1'
            />
            <span>
              · {targetName(schedule.targetDeviceId)} · {data.schedulerTimeZone ?? 'Scheduler time'}
            </span>
          </div>
          {schedule.enabled && schedule.nextRunAt && (
            <span className='text-xs text-foreground-muted'>
              Next{' '}
              <DateTimeValue
                value={schedule.nextRunAt}
                compact
              />{' '}
              (your time)
            </span>
          )}
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              size='icon-sm'
              variant='ghost'
              aria-label={`Schedule actions for ${schedule.name}`}
              disabled={actions.busy}
            >
              <IconDotsVertical
                aria-hidden
                className='size-4'
              />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align='end'
            className='min-w-44 p-2'
          >
            <DropdownMenuItem
              className='px-3 py-2'
              onSelect={() => actions.edit(schedule)}
            >
              Edit schedule
            </DropdownMenuItem>
            <DropdownMenuItem
              className='px-3 py-2'
              onSelect={() => void actions.toggle(schedule, !schedule.enabled)}
            >
              {schedule.enabled ? 'Pause schedule' : 'Resume schedule'}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              className='px-3 py-2 text-danger'
              onSelect={() => actions.remove(schedule)}
            >
              Remove schedule
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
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
            className='grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-start gap-x-2.5 py-2.5'
          >
            <IconWebhook
              aria-hidden
              className='mt-0.5 size-4 text-foreground-muted'
            />
            <div className='grid min-w-0 gap-1'>
              <div className='flex flex-wrap items-baseline gap-x-2'>
                <strong className='text-sm font-medium'>{endpoint.name}</strong>
                <span className='text-xs text-foreground-muted'>{webhookStatus(endpoint, now)}</span>
              </div>
              <span className='text-xs text-foreground-muted'>
                Incoming webhook · {targetName(listener.targetDeviceId)}
              </span>
              {Object.entries(listener.mappings).map(([key, path]) => (
                <span
                  className='break-all text-xs'
                  key={key}
                >
                  {key} ← {path}
                </span>
              ))}
              {delivery && outcome && (
                <span className='text-xs'>
                  Latest delivery · {deliveryStatusLabels[outcome.status]} ·{' '}
                  <DateTimeValue
                    compact
                    value={delivery.createdAt}
                  />
                </span>
              )}
              {listener.needsReview && (
                <span className='text-xs text-warning'>Workflow changed. Review inputs before the next delivery.</span>
              )}
              {/* Compact text actions, aligned with the row text above them. */}
              <div className='flex flex-wrap items-center gap-x-3 gap-y-0.5 text-sm lg:pointer-fine:-ml-2 lg:pointer-fine:gap-x-1 lg:pointer-fine:[&_button]:h-8 lg:pointer-fine:[&_button]:px-2'>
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
                <ResourceLink
                  className='px-2 py-1'
                  href={webhookHref(endpoint.id)}
                >
                  Manage shared webhook
                </ResourceLink>
              </div>
            </div>
          </li>
        )
      })
    )
  ]
  return (
    <section
      aria-labelledby={headingId}
      className='mb-8 grid min-w-0 gap-2'
    >
      <div className='grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1'>
        <h2
          id={headingId}
          className='font-medium touch:text-lg/6'
        >
          When it runs
        </h2>
        <Button
          size='sm'
          variant='secondary'
          onClick={() => {
            setWebhookKey(key => key + 1)
            setWebhookOpen(true)
          }}
        >
          <IconPlus aria-hidden />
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
      <AddTriggerDialog
        key={webhookKey}
        canWebhook={canRun}
        onSchedule={() => actions.create()}
        open={webhookOpen}
        onOpenChange={setWebhookOpen}
        workflow={workflow}
        endpoints={data.endpoints}
        targets={targets}
        canStart={data.canStart}
        canSwitchProfile={data.canSwitchProfile}
        dirty={dirty}
        onAdded={() => {
          setExpanded(true)
          toast({ title: 'Webhook trigger added', variant: 'success' })
        }}
      />
      {reviewListener &&
        !data.endpoints.some(endpoint => endpoint.listeners.some(listener => listener.id === reviewListener)) && (
          <Notice>The webhook connection has been removed.</Notice>
        )}
      {rows.length > 0 && (
        <>
          <ul className='grid gap-1'>{expanded || linked || reviewListener ? rows : rows.slice(0, 3)}</ul>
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
    </section>
  )
}
