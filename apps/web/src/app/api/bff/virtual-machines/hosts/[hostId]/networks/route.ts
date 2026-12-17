import { runRouteHandler } from '@/server/http/route-handler'
import { readNetworks } from '@/server/orchestrator/virtual-machines/reads'

export const GET = (_request: Request, context: { params: Promise<{ hostId: string }> }) =>
  runRouteHandler(async () => readNetworks((await context.params).hostId))
