import { runRouteHandler } from '@/server/http/route-handler'
import { readRouteJson } from '@/server/http/route-input'
import { pairExternalWirelessDevice } from '@/server/orchestrator/external-devices/operations'

export const POST = (request: Request) =>
  runRouteHandler(() => pairExternalWirelessDevice(() => readRouteJson(request)))
