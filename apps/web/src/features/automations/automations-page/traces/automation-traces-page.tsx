'use client'

import { useQuery } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { activeWorkflowRunsHref } from '@/features/automations/automations-page/traces/active-workflow-runs-href'
import { getBff } from '@/lib/http/bff'
import { ActionResultError } from '@/shared/actions/action-result'
import { appResourceHref } from '@/shared/model/applications/app-resource-links'
import { externalDeviceHref } from '@/shared/model/applications/external-device-links'
import { workflowTraceHref } from '@/shared/model/workflow-trace-href'
import { AutomationRunStatusBadge } from '@/shared/ui/automation/automation-run-status-badge'
import { WorkflowRunSummaryPanel } from '@/shared/ui/automation/workflow-run-summary-panel'
import { DateTimeValue } from '@/shared/ui/date-time-value'
import { PageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { PageTitleSkeleton } from '@/shared/ui/page/page-title-skeleton'
import { ResourceLink } from '@/shared/ui/resource-link'
import { StateView } from '@/shared/ui/state-view'
import { RunWorkflowOnDevice } from '../shared/run-workflow-on-device'
import { AutomationRunTrace } from './automation-run-trace'
import { AutomationTracesSection } from './automation-traces-section'
import type { WorkflowStarts } from '../editor/types'
import type { ApplicationName } from '@/shared/contracts/application'
import type {
  Automation,
  AutomationRun,
  AutomationRunHistoryRow,
  WorkflowRunHistoryQuery
} from '@/shared/contracts/automation'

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
  source?: { name: string; href: string }
  applications: ApplicationName[]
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
  const editorHref = automation ? `/automations/${encodeURIComponent(automation.id)}` : undefined
  const historyHref = automation ? workflowTraceHref(automation.id) : '/automations/runs'
  const trail = [
    { label: t('workflows'), href: '/automations' },
    { label: automation?.name ?? t('workflow'), href: editorHref }
  ]
  if (selectedRunId !== undefined) {
    const runLabel = automation?.name ?? t('workflowRun')
    const target = selectedRun && applications.find(app => app.id === selectedRun.targetDeviceId)
    return (
      <StandardPage>
        <PageHeader
          section={{ label: t('section') }}
          trail={
            automation || loading
              ? [...trail, { label: t('runHistory'), href: historyHref }]
              : [
                  {
                    label: catalogDisabled ? t('activeRuns') : t('allRuns'),
                    href: catalogDisabled ? activeWorkflowRunsHref : '/automations/runs'
                  }
                ]
          }
          title={
            selectedRun ? (
              <span className='flex flex-wrap items-center gap-3'>
                {runLabel}
                <AutomationRunStatusBadge
                  runId={selectedRun.id}
                  status={selectedRun.status}
                />
              </span>
            ) : (
              runLabel
            )
          }
          breadcrumbLabel={t('runDetails')}
          description={
            target && selectedRun ? (
              <ResourceLink
                href={
                  selectedRun.targetKind === 'external'
                    ? externalDeviceHref(target.id, 'workflows')
                    : `${appResourceHref(target.id, 'workflows')}&run=${encodeURIComponent(selectedRun.id)}`
                }
              >
                {target.name}
              </ResourceLink>
            ) : undefined
          }
        />
        <PageContent>
          {source ? (
            <p className='text-sm'>
              {t.rich('startedBy', {
                source: () => <ResourceLink href={source.href}>{source.name}</ResourceLink>
              })}
            </p>
          ) : (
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
                ['runId', 'targetDevice', 'profile', 'trigger', 'created', 'started', 'finished', 'duration'] as const
              ).map(field => ({ label: t(`loadingFields.${field}`), value: null }))}
            />
          ) : null}
          {selectedRun ? (
            <AutomationRunTrace
              key={selectedRun.id}
              run={selectedRun}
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
    )
  }
  return (
    <StandardPage
      gridToolbar
      className='gap-0'
    >
      <PageHeader
        section={{ label: t('section') }}
        trail={trail}
        title={loading ? <PageTitleSkeleton /> : t('title', { name: automation?.name ?? '' })}
        actions={canRun && automation ? <RunWorkflowOnDevice workflow={automation} /> : undefined}
        breadcrumbLabel={t('runHistory')}
      />
      <PageContent className='grid gap-6'>
        {deliveries === null && <p role='status'>{t('deliveriesFailed')}</p>}
        {automation && deliveries?.length ? (
          <details className='rounded-control border border-surface-border p-3'>
            <summary className='cursor-pointer font-medium'>{t('deliveries', { count: deliveries.length })}</summary>
            <ul className='mt-2 divide-y divide-surface-border'>
              {deliveries.map(delivery => (
                <li
                  key={delivery.id}
                  className='grid gap-1 py-2'
                >
                  <div>
                    <ResourceLink href={'/automations/webhooks/' + encodeURIComponent(delivery.endpointId)}>
                      {delivery.endpointName}
                    </ResourceLink>
                    {' · '}
                    <DateTimeValue
                      compact
                      value={delivery.createdAt}
                    />
                  </div>
                  {delivery.outcomes.map(outcome => (
                    <div
                      key={outcome.listenerId}
                      className='flex flex-wrap gap-x-2 text-sm'
                    >
                      {outcome.runId ? (
                        <ResourceLink href={workflowTraceHref(automation.id, outcome.runId)}>
                          {t('deliveryRunQueued')}
                        </ResourceLink>
                      ) : (
                        <span>{t('deliveryNoRun', { status: outcome.status })}</span>
                      )}
                      {outcome.targetDeviceId && (
                        <span>
                          {applications.find(app => app.id === outcome.targetDeviceId)?.name ?? outcome.targetDeviceId}
                        </span>
                      )}
                      {outcome.status === 'workflow_changed' && canRun && (
                        <ResourceLink
                          href={
                            '/automations/' +
                            encodeURIComponent(automation.id) +
                            '?reviewListener=' +
                            encodeURIComponent(outcome.listenerId)
                          }
                        >
                          {t('reviewInputs')}
                        </ResourceLink>
                      )}
                    </div>
                  ))}
                </li>
              ))}
            </ul>
          </details>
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
