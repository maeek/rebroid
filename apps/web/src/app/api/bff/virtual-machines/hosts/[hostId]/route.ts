import { runRouteHandler } from '@/server/http/route-handler'
import { readHost } from '@/server/orchestrator/virtual-machines/reads'

export const GET = (_request: Request, context: { params: Promise<{ hostId: string }> }) =>
  runRouteHandler(async () => readHost((await context.params).hostId))
