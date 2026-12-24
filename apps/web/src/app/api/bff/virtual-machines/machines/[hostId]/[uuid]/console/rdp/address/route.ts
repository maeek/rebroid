import { runRouteHandler } from '@/server/http/route-handler'
import { readRouteJson } from '@/server/http/route-input'
import { setRemoteDesktopAddress } from '@/server/orchestrator/virtual-machines/rdp'

export const PATCH = (request: Request, context: { params: Promise<{ hostId: string; uuid: string }> }) =>
  runRouteHandler(async () => {
    const { hostId, uuid } = await context.params
    return setRemoteDesktopAddress(hostId, uuid, await readRouteJson(request, undefined, 1024))
  })
