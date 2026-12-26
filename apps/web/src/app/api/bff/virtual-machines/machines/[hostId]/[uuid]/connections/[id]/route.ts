import { runRouteHandler } from '@/server/http/route-handler'
import { readRouteJson } from '@/server/http/route-input'
import { changeMachineConnection, deleteMachineConnection } from '@/server/orchestrator/virtual-machines/connections'

type Context = { params: Promise<{ hostId: string; uuid: string; id: string }> }

export const PATCH = (request: Request, context: Context) =>
  runRouteHandler(async () => {
    const { hostId, uuid, id } = await context.params
    return changeMachineConnection(hostId, uuid, id, await readRouteJson(request, undefined, 16_384))
  })

export const DELETE = (_request: Request, context: Context) =>
  runRouteHandler(async () => {
    const { hostId, uuid, id } = await context.params
    await deleteMachineConnection(hostId, uuid, id)
    return null
  })
