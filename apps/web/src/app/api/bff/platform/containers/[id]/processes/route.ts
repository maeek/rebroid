import { runRouteHandler } from '@/server/http/route-handler'
import { readPlatformContainerProcesses } from '@/server/orchestrator/platform/container-live-reads'

type RouteContext = { params: Promise<{ id: string }> }

export const GET = (request: Request, context: RouteContext) =>
  runRouteHandler(
    async () =>
      readPlatformContainerProcesses(
        {
          hostId: new URL(request.url).searchParams.get('host') ?? '',
          id: (await context.params).id
        },
        { response: 'api', signal: request.signal }
      ),
    { fallbackMessage: 'Could not load container processes.' }
  )
