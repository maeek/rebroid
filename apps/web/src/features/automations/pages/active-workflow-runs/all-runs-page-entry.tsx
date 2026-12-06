import { requireAutomationUser } from '@/server/orchestrator/automations/action-helpers'
import { orchestratorAutomationsClient } from '@/server/orchestrator/automations/client'
import { listWorkflowDeviceNames } from '@/server/orchestrator/automations/workflow-device-options'
import { requireFeature } from '@/server/orchestrator/features'
import { OrchestratorPageBoundary } from '@/server/orchestrator/orchestrator-page-boundary'
import { PlatformRouteUnavailable } from '@/shared/ui/page/platform-route-unavailable'
import { historyQueryFromSearchParams, type WorkflowGridSearchParams } from '../workflow-grid-query'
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
        const search = query.q?.toLowerCase()
        const matchingTargets = search
          ? targets.filter(target => target.name.toLowerCase().includes(search)).map(target => target.id)
          : []
        const page = await orchestratorAutomationsClient.searchRunHistory(
          user.ownerUserId,
          undefined,
          query,
          matchingTargets
        )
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
          gridQuery={{ ...query, page: page.page, pageSize: page.pageSize }}
        />
      )}
    </OrchestratorPageBoundary>
  )
}
