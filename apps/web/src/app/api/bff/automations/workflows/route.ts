import { runRouteHandler } from '@/server/http/route-handler'
import { parseRouteQuery, routeGridQuery } from '@/server/http/route-input'
import { requireWorkflowManager } from '@/server/orchestrator/automations/action-helpers'
import { orchestratorAutomationsClient } from '@/server/orchestrator/automations/client'
import { workflowGridQueryFromSearchParams } from '@/shared/model/workflow-grid-query'

/** A page of the workflows grid, for phones that load more as they scroll. */
export const GET = (request: Request) =>
  runRouteHandler(async () => {
    const user = await requireWorkflowManager('api')
    const params = parseRouteQuery(request, routeGridQuery)
    return orchestratorAutomationsClient.listGrid(user.ownerUserId, workflowGridQueryFromSearchParams(params))
  })
