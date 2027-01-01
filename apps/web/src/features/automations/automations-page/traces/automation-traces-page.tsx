'use client'

import { IconPencil } from '@tabler/icons-react'
import { useQuery } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { getBff } from '@/lib/http/bff'
import { ActionResultError } from '@/shared/actions/action-result'
import { isActiveRunStatus } from '@/shared/model/automation-run-status'
import { workflowTraceHref } from '@/shared/model/workflow-trace-href'
import { workflowMachineLookup } from '@/shared/model/workflows/workflow-machine'
import { pagePath } from '@/shared/navigation/path'
import { AutomationRunStatusBadge } from '@/shared/ui/automation/automation-run-status-badge'
import { ParentRun } from '@/shared/ui/automation/parent-run'
import { workflowMachineHref } from '@/shared/ui/automation/workflow-machine'
import { WorkflowRunSummaryPanel } from '@/shared/ui/automation/workflow-run-summary-panel'
import { PageBarLink, PageWithBar } from '@/shared/ui/page/page-action-bar'
import { PageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { PageTitleSkeleton } from '@/shared/ui/page/page-title-skeleton'
import { ResourceLink } from '@/shared/ui/resource-link'
import { StateView } from '@/shared/ui/state-view'
import { RunWorkflowOnDevice } from '../shared/run-workflow-on-device'
import { AutomationRunTrace } from './automation-run-trace'
import { AutomationTracesSection } from './automation-traces-section'
import { WorkflowDeliveries } from './workflow-deliveries'
import type { WorkflowStarts } from '../editor/types'
import type {
  Automation,
  AutomationRun,
  AutomationRunHistoryRow,
  WorkflowMachine,
  WorkflowRunHistoryQuery
} from '@/shared/contracts/automation'
import type { Route } from 'next'

export function AutomationTracesPage({
  applications,
  source,
  catalogDisabled = false,
  deliveries,
  automation,
  runs,
  gridQuery,
  total,
  nextCursor,
  canRun = false,
  initialRun,
  selectedRunId,
  loading = false
}: {
  deliveries?: WorkflowStarts['deliveries'] | null
  catalogDisabled?: boolean
  source?: { name: string; href: Route }
  applications: WorkflowMachine[]
  automation: Pick<Automation, 'id' | 'name'> | null
  canRun?: boolean
  loading?: boolean
  gridQuery?: WorkflowRunHistoryQuery
  total?: number
  nextCursor?: string | null
  runs: AutomationRunHistoryRow[]
  initialRun?: AutomationRun
  selectedRunId?: string
}) {
  const t = useTranslations('automationRuns.page')
  const tHistory = useTranslations('automationRuns.history')
  const detail = useQuery({
    queryKey: ['workflow-trace-run', initialRun?.automationId, selectedRunId],
    queryFn: ({ signal }) => {
      const query = new URLSearchParams({ workflow: initialRun!.automationId })
      return getBff<AutomationRun>(`/api/bff/automations/runs/${encodeURIComponent(selectedRunId!)}?${query}`, signal)
    },
    initialData: initialRun,
    enabled: false,
    gcTime: 0,
    retry: false
  })
  const accessLost =
    detail.error instanceof ActionResultError &&
    ['unauthenticated', 'forbidden', 'not_found'].includes(detail.error.failure.code)
  const selectedRun = accessLost || !initialRun ? undefined : detail.data
  const historyHref = automation ? workflowTraceHref(automation.id) : pagePath('/automations/runs')
  if (selectedRunId !== undefined) {
    const runLabel = automation?.name ?? t('workflowRun')
    // A run outlives its workflow, and then stands under the runs of all workflows.
    const page = catalogDisabled ? '/automations/runs/active' : '/automations/runs'
    const runName = tHistory('runShort', { id: selectedRunId.slice(0, 8) })
    const target = selectedRun && workflowMachineLookup(applications).of(selectedRun)
    return (
      // A run whose workflow is gone stands under a list instead, which keeps the tabs.
      <PageWithBar
        page='/automations/workflows/[id]/runs/[run]'
        enabled={loading || automation !== null}
        tools={
          automation ? (
            <PageBarLink
              href={pagePath('/automations/workflows/[id]', { id: automation.id })}
              icon={IconPencil}
              label={t('edit')}
              name={t('editWorkflow')}
            />
          ) : null
        }
      >
        <StandardPage>
          <PageHeader
            {...(automation || loading
              ? { page: '/automations/workflows/[id]/runs/[run]', resource: runName, parentResource: automation?.name }
              : { page, detail: runName })}
            title={
              selectedRun ? (
                <span className='flex flex-wrap items-center gap-3'>
                  {runLabel}
                  <AutomationRunStatusBadge
                    runId={selectedRun.id}
                    status={selectedRun.cleaningUp ? 'cleaning-up' : selectedRun.status}
                  />
                </span>
              ) : (
                runLabel
              )
            }
            actions={
              canRun && automation && selectedRun && !isActiveRunStatus(selectedRun.status) ? (
                <RunWorkflowOnDevice workflow={automation} />
              ) : undefined
            }
            description={
              target && selectedRun ? (
                <ResourceLink href={workflowMachineHref(target, selectedRun.id)}>{target.name}</ResourceLink>
              ) : undefined
            }
          />
          <PageContent>
            {selectedRun?.parent ? <ParentRun parent={selectedRun.parent} /> : null}
            {source ? (
              <p className='text-sm'>
                {t.rich('startedBy', {
                  source: () => <ResourceLink href={source.href}>{source.name}</ResourceLink>
                })}
              </p>
            ) : (
              !selectedRun?.parent &&
              (selectedRun?.automationTriggerId || selectedRun?.webhookEndpointId) && (
                <p className='break-all text-sm text-foreground-muted'>
                  {t('recordedSource', { id: selectedRun.automationTriggerId ?? selectedRun.webhookEndpointId ?? '' })}
                </p>
              )
            )}
            {loading ? (
              <WorkflowRunSummaryPanel
                loading
                fields={(
                  ['runId', 'target', 'profile', 'trigger', 'created', 'started', 'finished', 'duration'] as const
                ).map(field => ({ label: t(`loadingFields.${field}`), value: null }))}
              />
            ) : null}
            {selectedRun ? (
              <AutomationRunTrace
                key={selectedRun.id}
                run={selectedRun}
                machines={applications}
                showTargetId={!target}
                refresh={() => detail.refetch({ throwOnError: true })}
              />
            ) : null}
            {!loading && !selectedRun ? (
              <StateView
                kind='not-found'
                title={t('runUnavailable')}
                description={t('runUnavailableDescription')}
                actions={[{ label: t('runHistory'), href: historyHref }]}
              />
            ) : null}
          </PageContent>
        </StandardPage>
      </PageWithBar>
    )
  }
  return (
    <StandardPage
      gridToolbar
      className='gap-0'
    >
      <PageHeader
        page='/automations/workflows/[id]/runs'
        resource={automation?.name}
        title={loading ? <PageTitleSkeleton /> : t('title', { name: automation?.name ?? '' })}
        actions={canRun && automation ? <RunWorkflowOnDevice workflow={automation} /> : undefined}
      />
      <PageContent className='grid gap-6'>
        {deliveries === null && <p role='status'>{t('deliveriesFailed')}</p>}
        {automation && deliveries?.length ? (
          <WorkflowDeliveries
            workflowId={automation.id}
            deliveries={deliveries}
            machines={applications}
            canRun={canRun}
          />
        ) : null}

        <AutomationTracesSection
          loading={loading}
          applications={applications}
          runs={runs}
          gridQuery={gridQuery}
          total={total}
          nextCursor={nextCursor}
          workflowId={automation?.id}
        />
      </PageContent>
    </StandardPage>
  )
}
