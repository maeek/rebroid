'use client'

import { useState } from 'react'
import { IconEdit, IconFileText, IconListDetails, IconPlayerPlay, IconPlayerStop } from '@tabler/icons-react'
import { useQuery } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { MutationButton } from '@/components/ui/mutation-button'
import { Notice } from '@/components/ui/notice'
import { Section } from '@/components/ui/section'
import { TabsList, TabsPanel, TabsRoot, TabsTrigger } from '@/components/ui/tabs'
import { getBff } from '@/lib/http/bff'
import { ActionResultError } from '@/shared/actions/action-result'
import { isActiveRunStatus } from '@/shared/model/automation-run-status'
import { pagePath } from '@/shared/navigation/path'
import { AutomationRunEventsPanel } from '@/shared/ui/automation/automation-run-live-events'
import { AutomationRunStatusBadge } from '@/shared/ui/automation/automation-run-status-badge'
import { useWorkflowRunUpdates } from '@/shared/ui/automation/use-workflow-run-updates'
import { WorkflowRunProgress } from '@/shared/ui/automation/workflow-run-progress'
import { ResourceLink } from '@/shared/ui/resource-link'
import { StateView } from '@/shared/ui/state-view'
import { AppWorkflowRunSummary, useRecentWorkflowRuns } from './app-workflow-run-summary'
import { AppWorkflowRunDetailsLoading } from './app-workflows-loading'
import type { ApplicationWorkflowRun } from '@/shared/contracts/application-workflow-history'
import type { Route } from 'next'

export function AppWorkflowRunDetails({
  endpoint,
  runId,
  canViewFullTrace,
  canEditWorkflow = canViewFullTrace,
  href,
  onOpenRun,
  onRunAgain
}: {
  endpoint: string
  runId: string
  canViewFullTrace: boolean
  canEditWorkflow?: boolean
  href: (runId: string) => Route
  onOpenRun: (runId: string) => void
  /** Opens the run dialog for the same workflow; omitted where this tab cannot start runs. */
  onRunAgain?: (workflowId: string) => void
}) {
  const t = useTranslations('viewer.workflows')
  const [tab, setTab] = useState('summary')
  const query = useQuery({
    queryKey: ['application-workflow-run', endpoint, runId],
    queryFn: ({ signal }) => getBff<ApplicationWorkflowRun>(`${endpoint}/${encodeURIComponent(runId)}`, signal),
    refetchOnMount: 'always',
    retry: false
  })
  const accessLost =
    query.error instanceof ActionResultError &&
    ['unauthenticated', 'forbidden', 'not_found'].includes(query.error.failure.code)
  const run = accessLost ? undefined : query.data
  const { feed, active, stopping, stop, stopError } = useWorkflowRunUpdates(run, tab === 'events', () =>
    query.refetch({ throwOnError: true })
  )
  const finished = Boolean(run && !isActiveRunStatus(feed.status))
  const recent = useRecentWorkflowRuns(endpoint, run?.automationId ?? '', Boolean(run?.automationName) && finished)
  if (!run) {
    const unavailable = query.error instanceof ActionResultError && query.error.failure.code === 'not_found'
    return query.error ? (
      <StateView
        scope='grid'
        kind='error'
        title={unavailable ? t('details.notFound') : t('details.loadFailed')}
        description={unavailable ? t('details.notFoundDescription') : query.error.message}
        actions={unavailable ? undefined : [{ label: t('details.retry'), onClick: () => void query.refetch() }]}
      />
    ) : (
      <AppWorkflowRunDetailsLoading />
    )
  }

  return (
    <Section
      title={run.automationName ?? t('deletedWorkflow')}
      surface='plain'
      headingSpacing='compact'
      titleClassName='flex-wrap items-center gap-x-3 gap-y-2'
      actions={
        <div className='flex flex-wrap items-center gap-2'>
          <AutomationRunStatusBadge
            runId={run.id}
            status={stopping ? 'canceling' : feed.status}
          />
          {run.automationName && onRunAgain && !active ? (
            <Button
              variant='secondary'
              size='sm'
              onClick={() => onRunAgain(run.automationId)}
            >
              <IconPlayerPlay />
              {t('details.runAgain')}
            </Button>
          ) : null}
          {run.automationName && canEditWorkflow ? (
            <Button
              variant='secondary'
              size='sm'
              asChild
            >
              <ResourceLink href={pagePath('/automations/workflows/[id]', { id: run.automationId })}>
                <IconEdit />
                {run.status === 'failed' ? t('details.fixInEditor') : t('details.openInEditor')}
              </ResourceLink>
            </Button>
          ) : null}
          {active ? (
            <MutationButton
              animate
              variant='secondary'
              size='sm'
              pending={stopping}
              pendingLabel={t('details.stopping')}
              onClick={() => void stop()}
            >
              <IconPlayerStop />
              {t('details.stopRun')}
            </MutationButton>
          ) : null}
        </div>
      }
    >
      {query.error ? (
        <Notice
          title={t('details.refreshFailed')}
          tone='warning'
        />
      ) : null}
      {stopError ? (
        <Notice
          title={t('details.stopFailed')}
          description={stopError.message}
          tone='danger'
        />
      ) : null}
      <TabsRoot
        value={tab}
        onValueChange={setTab}
        className='grid min-w-0 gap-3'
      >
        <TabsList
          ariaLabel={t('details.label')}
          variant='resource'
          className='w-fit max-w-full'
        >
          <TabsTrigger
            value='summary'
            icon={<IconFileText className='size-4' />}
          >
            {t('details.summary')}
          </TabsTrigger>
          <TabsTrigger
            value='events'
            icon={<IconListDetails className='size-4' />}
          >
            {t('details.events')}
          </TabsTrigger>
        </TabsList>
        <TabsPanel
          value='summary'
          className='grid min-w-0 gap-3'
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
          <AppWorkflowRunSummary
            run={{ ...run, status: feed.status }}
            recent={recent.data?.items}
            canViewFullTrace={canViewFullTrace}
            href={href}
            onOpenRun={onOpenRun}
          />
        </TabsPanel>
        <TabsPanel value='events'>
          {tab === 'events' ? (
            <AutomationRunEventsPanel
              run={run}
              feed={feed}
            />
          ) : null}
        </TabsPanel>
      </TabsRoot>
    </Section>
  )
}
