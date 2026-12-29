import { runRouteHandler } from '@/server/http/route-handler'
import { readHostMetrics } from '@/server/orchestrator/platform/metric-reads'

type RouteContext = { params: Promise<{ hostId: string }> }

export const GET = (request: Request, context: RouteContext) =>
  runRouteHandler(
    async () =>
      readHostMetrics(
        {
          hostId: (await context.params).hostId,
          range: new URL(request.url).searchParams.get('range') ?? undefined
        },
        { response: 'api', signal: request.signal }
      ),
    { fallbackMessage: 'Could not load what the host used.' }
  )
