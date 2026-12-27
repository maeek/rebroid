import { runRouteHandler } from '@/server/http/route-handler'
import { readRouteJson } from '@/server/http/route-input'
import { chooseRemoteDesktopSignIn } from '@/server/orchestrator/virtual-machines/rdp'

export const PATCH = (request: Request, context: { params: Promise<{ hostId: string; uuid: string }> }) =>
  runRouteHandler(async () => {
    const { hostId, uuid } = await context.params
    return chooseRemoteDesktopSignIn(hostId, uuid, await readRouteJson(request, undefined, 1024))
  })
