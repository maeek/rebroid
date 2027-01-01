import { runRouteHandler } from '@/server/http/route-handler'
import { readContainerGlance } from '@/server/orchestrator/platform/glance-reads'

type RouteContext = { params: Promise<{ id: string }> }

export const GET = (request: Request, context: RouteContext) =>
  runRouteHandler(async () =>
    readContainerGlance({
      hostId: new URL(request.url).searchParams.get('host') ?? '',
      id: (await context.params).id
    })
  )
