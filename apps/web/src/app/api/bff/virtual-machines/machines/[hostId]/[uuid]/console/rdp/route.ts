import { runRouteHandler } from '@/server/http/route-handler'
import { readRemoteDesktopInfo } from '@/server/orchestrator/virtual-machines/rdp'

export const GET = (_request: Request, context: { params: Promise<{ hostId: string; uuid: string }> }) =>
  runRouteHandler(async () => {
    const { hostId, uuid } = await context.params
    return readRemoteDesktopInfo(hostId, uuid)
  })
