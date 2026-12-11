import { requireAutomationUser } from '@/server/orchestrator/automations/action-helpers'
import { orchestratorAutomationsClient } from '@/server/orchestrator/automations/client'
import { searchWorkflowRunHistory } from '@/server/orchestrator/automations/run-history-search'
import { listWorkflowDeviceNames } from '@/server/orchestrator/automations/workflow-device-options'
import { requireFeature } from '@/server/orchestrator/features'
import { OrchestratorPageBoundary } from '@/server/orchestrator/orchestrator-page-boundary'
import { historyQueryFromSearchParams, type WorkflowGridSearchParams } from '@/shared/model/workflow-grid-query'
import { PlatformRouteUnavailable } from '@/shared/ui/page/platform-route-unavailable'
import { AllRunsContent } from './all-runs-content'

export async function AllRunsPageEntry({ searchParams }: { searchParams: Promise<WorkflowGridSearchParams> }) {
  await requireFeature('feature.workflows')
  const query = historyQueryFromSearchParams(await searchParams)
  return (
    <OrchestratorPageBoundary
      load={async () => {
        const user = await requireAutomationUser('automations:manage')
        const [targets, workflows] = await Promise.all([
          listWorkflowDeviceNames(user),
          orchestratorAutomationsClient.listOptions(user.ownerUserId)
        ])
        const page = await searchWorkflowRunHistory(user, undefined, query, targets)
        return { targets, workflows, page }
      }}
      fallback={requestId => (
        <PlatformRouteUnavailable
          title='All runs'
          description='Review workflow executions.'
          requestId={requestId}
          section={{ label: 'Workflows' }}
        />
      )}
    >
      {({ targets, workflows, page }) => (
        <AllRunsContent
          targets={targets}
          workflowNames={Object.fromEntries(workflows.map(item => [item.id, item.name]))}
          runs={page.items}
          total={page.total}
          nextCursor={page.nextCursor}
          gridQuery={{ ...query, page: page.page, pageSize: page.pageSize }}
        />
      )}
    </OrchestratorPageBoundary>
  )
}
