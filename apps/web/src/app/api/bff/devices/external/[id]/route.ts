import { runRouteHandler } from '@/server/http/route-handler'
import { readRouteJson } from '@/server/http/route-input'
import { operateExternalDevice } from '@/server/orchestrator/external-devices/operations'

export const POST = (request: Request, { params }: { params: Promise<{ id: string }> }) =>
  runRouteHandler(async () => operateExternalDevice((await params).id, () => readRouteJson(request)))
