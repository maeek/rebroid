import { runSafeAction } from '@/server/actions/safe-action'
import { requireAutomationUser } from '@/server/orchestrator/automations/action-helpers'
import { orchestratorAutomationsClient } from '@/server/orchestrator/automations/client'
import { listWorkflowDevices } from '@/server/orchestrator/automations/workflow-device-options'
import { loadWorkflowTypes } from '@/server/orchestrator/automations/workflow-types'
import { loadWorkflowHistoryRetention } from '@/server/orchestrator/scheduled-tasks/workflow-history-retention'
import { workflowGridQueryFromSearchParams, type WorkflowGridSearchParams } from '@/shared/model/workflow-grid-query'
import { hasPermission } from '@/shared/permissions/permissions'

export const loadAutomationsListPageData = (searchParams: WorkflowGridSearchParams) =>
  runSafeAction(
    async () => {
      const user = await requireAutomationUser('automations:manage')
      const gridQuery = workflowGridQueryFromSearchParams(searchParams)
      const [automationsPage, applications, machineTypes, workflowHistoryRetention] = await Promise.all([
        orchestratorAutomationsClient.listGrid(user.ownerUserId, gridQuery),
        listWorkflowDevices(user),
        loadWorkflowTypes(user.permissions),
        loadWorkflowHistoryRetention()
      ])
      return {
        applications,
        canRun: hasPermission(user.permissions, 'automations:run'),
        automationsPage,
        gridQuery,
        machineTypes,
        workflowHistoryRetention
      }
    },
    { logLabel: 'Load workflows' }
  )
