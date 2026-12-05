import { runSafeAction } from '@/server/actions/safe-action'
import { requireAutomationUser } from '@/server/orchestrator/automations/action-helpers'
import { orchestratorAutomationsClient } from '@/server/orchestrator/automations/client'
import { listWorkflowDeviceNames } from '@/server/orchestrator/automations/workflow-device-options'
import { loadWorkflowHistoryRetention } from '@/server/orchestrator/scheduled-tasks/workflow-history-retention'
import { hasPermission } from '@/shared/permissions/permissions'
import { workflowGridQueryFromSearchParams, type WorkflowGridSearchParams } from '../workflow-grid-query'

export const loadAutomationsListPageData = (searchParams: WorkflowGridSearchParams) =>
  runSafeAction(
    async () => {
      const user = await requireAutomationUser('automations:manage')
      const gridQuery = workflowGridQueryFromSearchParams(searchParams)
      const [automationsPage, applications, workflowHistoryRetention] = await Promise.all([
        orchestratorAutomationsClient.listGrid(user.ownerUserId, gridQuery),
        listWorkflowDeviceNames(user),
        loadWorkflowHistoryRetention()
      ])
      return {
        applications,
        canRun: hasPermission(user.permissions, 'automations:run'),
        automationsPage,
        gridQuery,
        workflowHistoryRetention
      }
    },
    { logLabel: 'Load workflows' }
  )
