import {
  listApplicationWorkflowRuns,
  workflowRunsQuerySchema
} from '@/server/automations/application-workflow-history-query'
import { runRouteHandler } from '@/server/http/route-handler'
import { parseRouteInput, parseRouteQuery, routeResourceId } from '@/server/http/route-input'

export const GET = (request: Request, context: { params: Promise<{ id: string }> }) =>
  runRouteHandler(async () => {
    const { id } = await context.params
    const query = parseRouteQuery(request, workflowRunsQuerySchema)
    return listApplicationWorkflowRuns(parseRouteInput(routeResourceId, id), query)
  })
