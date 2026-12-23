import { z } from 'zod'
import {
  listApplicationWorkflowRuns,
  workflowRunsQuerySchema
} from '@/server/automations/application-workflow-history-query'
import { runRouteHandler } from '@/server/http/route-handler'
import { parseRouteInput, parseRouteQuery, routeResourceId } from '@/server/http/route-input'

const paramsSchema = z.object({ hostId: routeResourceId, uuid: z.guid() })

export const GET = (request: Request, context: { params: Promise<{ hostId: string; uuid: string }> }) =>
  runRouteHandler(async () =>
    listApplicationWorkflowRuns(
      parseRouteInput(paramsSchema, await context.params),
      parseRouteQuery(request, workflowRunsQuerySchema)
    )
  )
