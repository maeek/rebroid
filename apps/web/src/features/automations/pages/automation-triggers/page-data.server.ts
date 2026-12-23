import { runSafeAction } from '@/server/actions/safe-action'
import { loadAddableKinds } from '@/server/orchestrator/addable-kinds'
import { requireAutomationUser } from '@/server/orchestrator/automations/action-helpers'
import { orchestratorAutomationsClient } from '@/server/orchestrator/automations/client'
import { validatedSearchParam } from '@/shared/model/search-params'
import { workflowGridQueryFromSearchParams, type WorkflowGridSearchParams } from '@/shared/model/workflow-grid-query'
import { hasPermission } from '@/shared/permissions/permissions'
import { loadScheduleMachines } from './schedule-machines.server'
import type { AutomationTriggersGridQuery } from '@/shared/contracts/automation'

const enabledValues = new Set<NonNullable<AutomationTriggersGridQuery['enabled']>>(['true', 'false'])

export const loadAutomationTriggersPageData = (searchParams: WorkflowGridSearchParams) =>
  runSafeAction(
    async () => {
      const user = await requireAutomationUser('automations:manage')
      const gridQuery = {
        ...workflowGridQueryFromSearchParams(searchParams),
        enabled: validatedSearchParam(searchParams.enabled, enabledValues)
      }
      const [machines, automations, triggersPage, addable] = await Promise.all([
        loadScheduleMachines(user),
        orchestratorAutomationsClient.listOptions(user.ownerUserId),
        orchestratorAutomationsClient.listTriggersGrid(user.ownerUserId, gridQuery),
        loadAddableKinds(user)
      ])
      return {
        ...machines,
        canRun: hasPermission(user.permissions, 'automations:run'),
        canCreateApp: addable.includes('android'),
        automations,
        gridQuery,
        triggersPage
      }
    },
    { logLabel: 'Load workflow triggers' }
  )
