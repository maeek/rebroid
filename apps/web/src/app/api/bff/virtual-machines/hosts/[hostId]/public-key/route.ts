import { runRouteHandler } from '@/server/http/route-handler'
import { readHostPublicKey } from '@/server/orchestrator/virtual-machines/reads'

export const GET = (request: Request, context: { params: Promise<{ hostId: string }> }) =>
  runRouteHandler(async () =>
    readHostPublicKey((await context.params).hostId, new URL(request.url).searchParams.get('from'))
  )
