'use client'

import { useEffect, useEffectEvent, useId, useMemo, useState } from 'react'
import { resourceInputs, valueInputs } from '@rebroid/core/automation/workflow-inputs'
import { IconClock, IconDotsVertical, IconPlus, IconWebhook } from '@tabler/icons-react'
import { useRouter, useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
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
import { machinesByTarget, workflowMachineType } from '@/shared/model/workflows/workflow-machine'
import { pagePath } from '@/shared/navigation/path'
import { TargetMachineLink } from '@/shared/ui/automation/workflow-machine'
import { DateTimeValue } from '@/shared/ui/date-time-value'
import { ResourceLink } from '@/shared/ui/resource-link'
import { ScheduleValue } from '@/shared/ui/schedule/schedule-value'
import { useDeliveryStatusLabel, useOutcomeReason } from '../../pages/webhooks/editor-grids'
import { RemoveListener } from '../../pages/webhooks/endpoint-actions'
import { WebhookListenerDialog } from '../../pages/webhooks/listener-dialog'
import { useWebhookStateLabel, useWebhookStatusTime, webhookState } from '../../pages/webhooks/webhook-status'
import { useSkipReason } from '../shared/workflow-run-result'
import { getScheduleCron } from '../triggers/automation-trigger-utils'
import { AutomationTriggersPage, useInlineScheduleActions } from '../triggers/automation-triggers-page'
import { AddTriggerDialog } from './webhook-trigger-dialog'
import type { WorkflowStarts } from './types'
import type { ActionResult } from '@/shared/actions/action-result'
import type { Automation, AutomationOption } from '@/shared/contracts/automation'

export function WorkflowStartSection({
  workflow,
  starts,
  losesData,
  canRun,
  dirty
}: {
  workflow: Automation
  starts: ActionResult<WorkflowStarts>
  /** What the steps can delete or overwrite, for the question before a schedule or a webhook runs them. */
  losesData?: AutomationOption['losesData']
  canRun: boolean
  dirty: boolean
}) {
  const t = useTranslations('automationEditor.starts')
  const router = useRouter()
  if (!starts.ok)
    return (
      <Notice
        tone='warning'
        title={t('loadFailed')}
        retry={{ onRetry: () => router.refresh(), label: t('retry'), variant: 'outline', placement: 'body' }}
      />
    )
  const data = starts.data
  const option: AutomationOption = {
    id: workflow.id,
    name: workflow.name,
    machineInputs: workflow.machineInputs,
    description: workflow.description,
    tags: workflow.tags,
    inputRevision: workflow.inputRevision,
    configuredSecrets: workflow.configuredSecrets,
    inputs: valueInputs(workflow.definition.spec.inputs),
    resourceInputs: resourceInputs(workflow.definition.spec.inputs),
    losesData,
    topLevelStepCount: workflow.definition.spec.steps.length
  }
  return (
    <AutomationTriggersPage
      targetApps={data.targets}
      hostedMachines={data.hostedMachines}
      missing={data.missing}
      machines={data.machines}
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

function WorkflowStartSummary({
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
  const t = useTranslations('automationEditor.starts')
  const actions = useInlineScheduleActions()
  const [webhookOpen, setWebhookOpen] = useState(false)
  const [webhookKey, setWebhookKey] = useState(0)
  const [expanded, setExpanded] = useState(false)
  const reviewListener = useSearchParams()?.get('reviewListener')
  const [linked, setLinked] = useState(false)
  // A link from a delivery can name a connection that is gone by now. Removing it on this page says so itself.
  const sayWhenGone = useEffectEvent(() => {
    if (!reviewListener || data.endpoints.some(({ listeners }) => listeners.some(({ id }) => id === reviewListener)))
      return
    toast({ title: t('listenerRemoved') })
  })
  useEffect(() => sayWhenGone(), [reviewListener])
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
  const deliveryStatusLabel = useDeliveryStatusLabel()
  const webhookStateLabel = useWebhookStateLabel()
  const outcomeReason = useOutcomeReason()
  const skipReason = useSkipReason()
  const machineByTarget = useMemo(() => machinesByTarget(data.machines), [data.machines])
  const { targets, hostedMachines, missing, canStart, canSwitchProfile } = data
  const listenerMachines = { targets, hostedMachines, missing, canStart, canSwitchProfile }
  const rows = [
    ...data.schedules.map(schedule => {
      const skipped = skipReason(schedule)
      return (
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
                aria-label={t('editScheduleNamed', { name: schedule.name })}
                disabled={actions.busy}
                onClick={() => actions.edit(schedule)}
              >
                {schedule.name}
              </button>
              {!schedule.enabled && <span className='text-xs text-warning'>{t('paused')}</span>}
            </div>
            <div className='flex flex-wrap gap-x-1.5 text-xs text-foreground-muted'>
              <ScheduleValue
                expression={getScheduleCron(schedule)}
                className='flex items-baseline gap-1'
              />
              <span>
                {t.rich('scheduleDetails', {
                  target: () => (
                    <TargetMachineLink
                      target={schedule.target}
                      machines={machineByTarget}
                    />
                  ),
                  zone: data.schedulerTimeZone ?? t('schedulerTime')
                })}
              </span>
            </div>
            {schedule.enabled && schedule.nextRunAt && (
              <span className='text-xs text-foreground-muted'>
                {t.rich('nextRun', {
                  time: () => (
                    <DateTimeValue
                      value={schedule.nextRunAt}
                      compact
                    />
                  )
                })}
              </span>
            )}
            {skipped && <span className='text-xs text-warning'>{t('notStarted', { reason: skipped })}</span>}
          </div>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                size='icon-sm'
                variant='ghost'
                aria-label={t('scheduleActions', { name: schedule.name })}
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
                {t('editSchedule')}
              </DropdownMenuItem>
              <DropdownMenuItem
                className='px-3 py-2'
                onSelect={() => void actions.toggle(schedule, !schedule.enabled)}
              >
                {schedule.enabled ? t('pauseSchedule') : t('resumeSchedule')}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                className='px-3 py-2 text-danger'
                onSelect={() => actions.remove(schedule)}
              >
                {t('removeSchedule')}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </li>
      )
    }),
    ...data.endpoints.flatMap(endpoint =>
      endpoint.listeners.map(listener => {
        const delivery = data.deliveries.find(item => item.outcomes.some(outcome => outcome.listenerId === listener.id))
        const outcome = delivery?.outcomes.find(item => item.listenerId === listener.id)
        const reason = outcome && outcomeReason(outcome)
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
                <span className='text-xs text-foreground-muted'>{webhookStateLabel(webhookState(endpoint, now))}</span>
              </div>
              <span className='text-xs text-foreground-muted'>
                {t.rich('incomingWebhook', {
                  target: () => (
                    <TargetMachineLink
                      target={listener.target}
                      machines={machineByTarget}
                    />
                  )
                })}
              </span>
              {Object.entries(listener.mappings).map(([key, path]) => (
                <span
                  className='break-all text-xs'
                  key={key}
                >
                  {`${key} ← ${path}`}
                </span>
              ))}
              {delivery && outcome && (
                <span className='text-xs'>
                  {t.rich('latestDelivery', {
                    status: deliveryStatusLabel(outcome.status),
                    time: () => (
                      <DateTimeValue
                        compact
                        value={delivery.createdAt}
                      />
                    )
                  })}
                </span>
              )}
              {reason && <span className='text-xs text-warning'>{reason}</span>}
              {listener.needsReview && <span className='text-xs text-warning'>{t('needsReview')}</span>}
              {/* Compact text actions, aligned with the row text above them. */}
              <div className='flex flex-wrap items-center gap-x-3 gap-y-0.5 text-sm lg:pointer-fine:-ml-2 lg:pointer-fine:gap-x-1 lg:pointer-fine:[&_button]:h-8 lg:pointer-fine:[&_button]:px-2'>
                {canRun && (
                  <WebhookListenerDialog
                    workflows={[workflow]}
                    fixedWorkflow={workflow}
                    machines={listenerMachines}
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
                  label={t('removeListener')}
                />
                <ResourceLink
                  className='px-2 py-1'
                  href={pagePath('/automations/webhooks/[id]', { id: endpoint.id })}
                >
                  {t('manageWebhook')}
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
          {t('title')}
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
          {t('addTrigger')}
        </Button>
        {rows.length === 0 && (
          <p className='col-span-full text-sm text-foreground-muted'>
            {canRun && workflowMachineType(workflow) !== 'docker' ? t('emptyWithWebhook') : t('empty')}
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
        machines={listenerMachines}
        dirty={dirty}
        onAdded={() => {
          setExpanded(true)
          toast({ title: t('webhookAdded'), variant: 'success' })
        }}
      />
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
              {expanded ? t('showFewer') : t('showAll', { count: rows.length })}
            </Button>
          )}
        </>
      )}
    </section>
  )
}
