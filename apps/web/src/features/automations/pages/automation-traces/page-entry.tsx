import { OrchestratorPageBoundary } from '@/server/orchestrator/orchestrator-page-boundary'
import { firstSearchParamValue } from '@/shared/model/search-params'
import { historyQueryFromSearchParams, type WorkflowGridSearchParams } from '@/shared/model/workflow-grid-query'
import { workflowTraceHref } from '@/shared/model/workflow-trace-href'
import { PlatformRouteUnavailable } from '@/shared/ui/page/platform-route-unavailable'
import { AutomationTracesPage } from '../../automations-page/traces/automation-traces-page'
import { loadAutomationTracesPageData } from './page-data.server'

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
        <PlatformRouteUnavailable
          requestId={requestId}
          title={isRunDetail ? 'Run details' : 'Run history'}
          description='Inspect workflow execution history.'
          section={{ label: 'Automations' }}
          trail={[
            { label: 'Workflows', href: '/automations' },
            { label: 'Workflow', href: `/automations/${id}` },
            ...(isRunDetail ? [{ label: 'Run history', href: workflowTraceHref(id) }] : [])
          ]}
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
