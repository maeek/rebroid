import { machineRoute } from '@/server/http/machine-route'
import { runRouteHandler } from '@/server/http/route-handler'
import { readRouteJson } from '@/server/http/route-input'
import {
  ejectMachineGuestTools,
  insertMachineGuestTools,
  readMachineGuestTools
} from '@/server/orchestrator/virtual-machines/guest-tools'

type Context = { params: Promise<{ hostId: string; uuid: string }> }

export const GET = machineRoute(readMachineGuestTools)

export const POST = (request: Request, context: Context) =>
  runRouteHandler(async () => {
    const { hostId, uuid } = await context.params
    return insertMachineGuestTools(hostId, uuid, await readRouteJson(request, undefined, 1024))
  })

export const DELETE = (_request: Request, context: Context) =>
  runRouteHandler(async () => {
    const { hostId, uuid } = await context.params
    return ejectMachineGuestTools(hostId, uuid)
  })
