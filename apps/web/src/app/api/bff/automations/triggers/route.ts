import { runRouteHandler } from '@/server/http/route-handler'
import { parseRouteQuery, routeGridQuery } from '@/server/http/route-input'
import { requireWorkflowManager } from '@/server/orchestrator/automations/action-helpers'
import { orchestratorAutomationsClient } from '@/server/orchestrator/automations/client'
import { validatedSearchParam } from '@/shared/model/search-params'
import { workflowGridQueryFromSearchParams } from '@/shared/model/workflow-grid-query'
import type { AutomationTriggersGridQuery } from '@/shared/contracts/automation'

const enabledValues = new Set<NonNullable<AutomationTriggersGridQuery['enabled']>>(['true', 'false'])

/** A page of the schedules grid, for phones that load more as they scroll. */
export const GET = (request: Request) =>
  runRouteHandler(async () => {
    const user = await requireWorkflowManager('api')
    const params = parseRouteQuery(request, routeGridQuery)
    return orchestratorAutomationsClient.listTriggersGrid(user.ownerUserId, {
      ...workflowGridQueryFromSearchParams(params),
      enabled: validatedSearchParam(params.enabled, enabledValues)
    })
  })
