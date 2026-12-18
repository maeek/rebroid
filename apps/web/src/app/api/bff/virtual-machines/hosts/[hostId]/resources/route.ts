import { runRouteHandler } from '@/server/http/route-handler'
import { readHostResources } from '@/server/orchestrator/virtual-machines/reads'

export const GET = (request: Request, context: { params: Promise<{ hostId: string }> }) =>
  runRouteHandler(async () => readHostResources((await context.params).hostId, request.signal), {
    fallbackMessage: 'Could not read the live resources.'
  })
