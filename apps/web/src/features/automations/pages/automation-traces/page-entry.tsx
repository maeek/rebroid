import { useTranslations } from 'next-intl'
import { OrchestratorPageBoundary } from '@/server/orchestrator/orchestrator-page-boundary'
import { historyQueryFromSearchParams, type WorkflowGridSearchParams } from '@/shared/model/workflow-grid-query'
import { PlatformRouteUnavailable } from '@/shared/ui/page/platform-route-unavailable'
import { AutomationTracesPage } from '../../automations-page/traces/automation-traces-page'
import { loadAutomationTracesPageData } from './page-data.server'

function TracesUnavailable({ isRunDetail, requestId }: { isRunDetail: boolean; requestId?: string }) {
  const t = useTranslations('automationPages')
  return (
    <PlatformRouteUnavailable
      requestId={requestId}
      page={isRunDetail ? '/automations/workflows/[id]/runs/[run]' : '/automations/workflows/[id]/runs'}
      description={t('traces.description')}
    />
  )
}

/** The runs of a workflow, or one of them. */
export function AutomationTracesPageEntry({
  workflowId,
  runId,
  searchParams = {}
}: {
  workflowId: string
  runId?: string
  searchParams?: WorkflowGridSearchParams
}) {
  return (
    <OrchestratorPageBoundary
      load={() => loadAutomationTracesPageData(workflowId, runId, historyQueryFromSearchParams(searchParams))}
      fallback={requestId => (
        <TracesUnavailable
          isRunDetail={runId !== undefined}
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
          selectedRunId={runId}
        />
      )}
    </OrchestratorPageBoundary>
  )
}
