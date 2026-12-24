import { runRouteHandler } from '@/server/http/route-handler'
import { readOptionalRouteJson } from '@/server/http/route-input'
import { mintConsoleSession } from '@/server/orchestrator/virtual-machines/console-sessions'

export const POST = (request: Request, context: { params: Promise<{ hostId: string; uuid: string }> }) =>
  runRouteHandler(async () => {
    const { hostId, uuid } = await context.params
    return mintConsoleSession(hostId, uuid, () => readOptionalRouteJson(request, { maxBytes: 1024 }))
  })
