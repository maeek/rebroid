import { runRouteHandler } from '@/server/http/route-handler'
import { readContainerMetrics } from '@/server/orchestrator/platform/metric-reads'

type RouteContext = { params: Promise<{ id: string }> }

export const GET = (request: Request, context: RouteContext) =>
  runRouteHandler(
    async () => {
      const search = new URL(request.url).searchParams
      return readContainerMetrics(
        {
          hostId: search.get('host') ?? '',
          id: (await context.params).id,
          range: search.get('range') ?? undefined
        },
        { response: 'api', signal: request.signal }
      )
    },
    { fallbackMessage: 'Could not load what the container used.' }
  )
