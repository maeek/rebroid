import { runRouteHandler } from '@/server/http/route-handler'
import { readRouteJson } from '@/server/http/route-input'
import { loadExternalDeviceInventory, registerExternalDevice } from '@/server/orchestrator/external-devices/operations'

export const GET = () => runRouteHandler(() => loadExternalDeviceInventory('api'))
export const POST = (request: Request) => runRouteHandler(() => registerExternalDevice(() => readRouteJson(request)))
