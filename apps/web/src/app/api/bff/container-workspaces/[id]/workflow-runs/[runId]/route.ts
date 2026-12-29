import { z } from 'zod'
import { readApplicationWorkflowRun } from '@/server/automations/application-workflow-history-query'
import { runRouteHandler } from '@/server/http/route-handler'
import { parseRouteInput } from '@/server/http/route-input'

const paramsSchema = z.object({ id: z.guid(), runId: z.uuid() })

export const GET = (request: Request, context: { params: Promise<{ id: string; runId: string }> }) =>
  runRouteHandler(async () => {
    const { id, runId } = parseRouteInput(paramsSchema, await context.params)
    return readApplicationWorkflowRun({ containerWorkspaceId: id }, runId, request.signal)
  })
