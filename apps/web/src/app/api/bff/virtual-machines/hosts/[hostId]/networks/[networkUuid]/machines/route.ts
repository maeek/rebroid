import { runRouteHandler } from '@/server/http/route-handler'
import { readNetworkAddresses } from '@/server/orchestrator/virtual-machines/reads'

export const GET = (_request: Request, context: { params: Promise<{ hostId: string; networkUuid: string }> }) =>
  runRouteHandler(async () => {
    const { hostId, networkUuid } = await context.params
    return readNetworkAddresses(hostId, networkUuid)
  })
