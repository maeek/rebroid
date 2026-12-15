import { OrchestratorPageBoundary } from '@/server/orchestrator/orchestrator-page-boundary'
import { ActiveWorkflowRunsPage, ActiveWorkflowRunsUnavailable } from './active-workflow-runs-page'
import { loadActiveWorkflowRuns } from './page-data.server'

export const ActiveWorkflowRunsPageEntry = () => (
  <OrchestratorPageBoundary
    load={loadActiveWorkflowRuns}
    fallback={requestId => <ActiveWorkflowRunsUnavailable requestId={requestId} />}
  >
    {({ runs, targets }) => (
      <ActiveWorkflowRunsPage
        runs={runs}
        targets={targets}
      />
    )}
  </OrchestratorPageBoundary>
)
