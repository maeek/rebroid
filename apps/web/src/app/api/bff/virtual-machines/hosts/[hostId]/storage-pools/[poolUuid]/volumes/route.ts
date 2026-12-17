import { runRouteHandler } from '@/server/http/route-handler'
import { readVolumes } from '@/server/orchestrator/virtual-machines/reads'

export const GET = (_request: Request, context: { params: Promise<{ hostId: string; poolUuid: string }> }) =>
  runRouteHandler(async () => {
    const { hostId, poolUuid } = await context.params
    return readVolumes(hostId, poolUuid)
  })
