import { runRouteHandler } from '@/server/http/route-handler'
import { readNetworkGlance } from '@/server/orchestrator/platform/glance-reads'

type RouteContext = { params: Promise<{ id: string }> }

export const GET = (request: Request, context: RouteContext) =>
  runRouteHandler(async () =>
    readNetworkGlance({
      hostId: new URL(request.url).searchParams.get('host') ?? '',
      id: (await context.params).id
    })
  )
