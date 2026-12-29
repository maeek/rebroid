import { z } from 'zod'
import {
  listApplicationWorkflowRuns,
  workflowRunsQuerySchema
} from '@/server/automations/application-workflow-history-query'
import { runRouteHandler } from '@/server/http/route-handler'
import { parseRouteInput, parseRouteQuery } from '@/server/http/route-input'

const paramsSchema = z.object({ id: z.guid() })

export const GET = (request: Request, context: { params: Promise<{ id: string }> }) =>
  runRouteHandler(async () =>
    listApplicationWorkflowRuns(
      { containerWorkspaceId: parseRouteInput(paramsSchema, await context.params).id },
      parseRouteQuery(request, workflowRunsQuerySchema)
    )
  )
