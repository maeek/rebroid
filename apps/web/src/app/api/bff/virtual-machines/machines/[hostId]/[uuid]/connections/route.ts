import { runRouteHandler } from '@/server/http/route-handler'
import { readRouteJson } from '@/server/http/route-input'
import { createMachineConnection, readMachineConnections } from '@/server/orchestrator/virtual-machines/connections'

type Context = { params: Promise<{ hostId: string; uuid: string }> }

export const GET = (_request: Request, context: Context) =>
  runRouteHandler(async () => {
    const { hostId, uuid } = await context.params
    return readMachineConnections(hostId, uuid)
  })

export const POST = (request: Request, context: Context) =>
  runRouteHandler(async () => {
    const { hostId, uuid } = await context.params
    return createMachineConnection(hostId, uuid, await readRouteJson(request, undefined, 16_384))
  })
