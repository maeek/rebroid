import { z } from 'zod'
import { readApplicationWorkflowRun } from '@/server/automations/application-workflow-history-query'
import { runRouteHandler } from '@/server/http/route-handler'
import { parseRouteInput, routeResourceId } from '@/server/http/route-input'

const paramsSchema = z.object({ hostId: routeResourceId, uuid: z.guid(), runId: z.uuid() })

export const GET = (request: Request, context: { params: Promise<{ hostId: string; uuid: string; runId: string }> }) =>
  runRouteHandler(async () => {
    const { runId, ...machine } = parseRouteInput(paramsSchema, await context.params)
    return readApplicationWorkflowRun(machine, runId, request.signal)
  })
