import { runRouteHandler } from '@/server/http/route-handler'
import { readRouteJson } from '@/server/http/route-input'
import { trustMachineConnection } from '@/server/orchestrator/virtual-machines/connections'

export const POST = (request: Request, context: { params: Promise<{ hostId: string; uuid: string; id: string }> }) =>
  runRouteHandler(async () => {
    const { hostId, uuid, id } = await context.params
    return trustMachineConnection(hostId, uuid, id, await readRouteJson(request, undefined, 1024))
  })
