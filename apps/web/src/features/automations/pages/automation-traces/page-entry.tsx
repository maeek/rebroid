import { useTranslations } from 'next-intl'
import { OrchestratorPageBoundary } from '@/server/orchestrator/orchestrator-page-boundary'
import { firstSearchParamValue } from '@/shared/model/search-params'
import { historyQueryFromSearchParams, type WorkflowGridSearchParams } from '@/shared/model/workflow-grid-query'
import { workflowTraceHref } from '@/shared/model/workflow-trace-href'
import { PlatformRouteUnavailable } from '@/shared/ui/page/platform-route-unavailable'
import { AutomationTracesPage } from '../../automations-page/traces/automation-traces-page'
import { loadAutomationTracesPageData } from './page-data.server'

function TracesUnavailable({ id, isRunDetail, requestId }: { id: string; isRunDetail: boolean; requestId?: string }) {
  const t = useTranslations('automationPages')
  return (
    <PlatformRouteUnavailable
      requestId={requestId}
      title={isRunDetail ? t('traces.runDetails') : t('traces.runHistory')}
      description={t('traces.description')}
      section={{ label: t('sections.automations') }}
      trail={[
        { label: t('sections.workflows'), href: '/automations' },
        { label: t('routes.workflow'), href: `/automations/${id}` },
        ...(isRunDetail ? [{ label: t('traces.runHistory'), href: workflowTraceHref(id) }] : [])
      ]}
    />
  )
}

export async function AutomationTracesPageEntry({
  params,
  searchParams
}: {
  params: Promise<{ id: string }>
  searchParams?: Promise<WorkflowGridSearchParams>
}) {
  const { id } = await params
  const query = await searchParams
  const run = firstSearchParamValue(query?.run)
  const isRunDetail = run !== undefined
  return (
    <OrchestratorPageBoundary
      load={() => loadAutomationTracesPageData(id, run, historyQueryFromSearchParams(query ?? {}))}
      fallback={requestId => (
        <TracesUnavailable
          id={id}
          isRunDetail={isRunDetail}
          requestId={requestId}
        />
      )}
    >
      {({
        applications,
        automation,
        runs,
        gridQuery,
        total,
        nextCursor,
        selectedRun,
        canRun,
        source,
        deliveries,
        catalogDisabled
      }) => (
        <AutomationTracesPage
          catalogDisabled={catalogDisabled}
          source={source}
          deliveries={deliveries}
          canRun={canRun}
          applications={applications}
          automation={automation}
          runs={runs}
          gridQuery={gridQuery}
          total={total}
          nextCursor={nextCursor}
          initialRun={selectedRun}
          selectedRunId={run}
        />
      )}
    </OrchestratorPageBoundary>
  )
}
