import { runRouteHandler } from '@/server/http/route-handler'
import { readNetworkCandidateContainers } from '@/server/orchestrator/platform/network-reads'

type RouteContext = { params: Promise<{ hostId: string }> }

export const GET = (request: Request, context: RouteContext) =>
  runRouteHandler(
    async () =>
      readNetworkCandidateContainers((await context.params).hostId, { response: 'api', signal: request.signal }),
    { fallbackMessage: 'Could not load the containers.' }
  )
