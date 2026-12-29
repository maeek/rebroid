import { runRouteHandler } from '@/server/http/route-handler'
import { readDockerEngine } from '@/server/orchestrator/platform/engine-reads'

type RouteContext = { params: Promise<{ hostId: string }> }

export const GET = (request: Request, context: RouteContext) =>
  runRouteHandler(
    async () => readDockerEngine((await context.params).hostId, { response: 'api', signal: request.signal }),
    { fallbackMessage: 'Could not load the container engine.' }
  )
