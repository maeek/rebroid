import { runRouteHandler } from '@/server/http/route-handler'
import { readImageGlance } from '@/server/orchestrator/platform/glance-reads'

type RouteContext = { params: Promise<{ id: string }> }

export const GET = (request: Request, context: RouteContext) =>
  runRouteHandler(async () =>
    readImageGlance({
      hostId: new URL(request.url).searchParams.get('host') ?? '',
      id: (await context.params).id
    })
  )
