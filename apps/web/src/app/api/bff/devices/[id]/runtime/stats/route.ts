import { runRouteHandler } from '@/server/http/route-handler'
import { readApplicationRuntimeStats } from '@/server/orchestrator/applications/application-runtime-stats'

type RouteContext = { params: Promise<{ id: string }> }

export const GET = (request: Request, context: RouteContext) =>
  runRouteHandler(
    async () =>
      readApplicationRuntimeStats({ id: (await context.params).id }, { response: 'api', signal: request.signal }),
    { fallbackMessage: 'Could not read the live resources.' }
  )
