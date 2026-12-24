import { runRouteHandler } from '@/server/http/route-handler'
import { readPlatformContainerStats } from '@/server/orchestrator/platform/container-live-reads'
import { localDockerHostId } from '@/shared/model/platform/docker-host'

type RouteContext = { params: Promise<{ id: string }> }

export const GET = (request: Request, context: RouteContext) =>
  runRouteHandler(async () =>
    readPlatformContainerStats(
      {
        hostId: new URL(request.url).searchParams.get('host') ?? localDockerHostId,
        id: (await context.params).id
      },
      { response: 'api', signal: request.signal }
    )
  )
