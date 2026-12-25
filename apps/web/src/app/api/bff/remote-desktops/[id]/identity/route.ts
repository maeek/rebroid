import { runRouteHandler } from '@/server/http/route-handler'
import { readRouteJson } from '@/server/http/route-input'
import { trustRemoteDesktop } from '@/server/orchestrator/remote-desktops/sessions'

export const POST = (request: Request, context: { params: Promise<{ id: string }> }) =>
  runRouteHandler(async () =>
    trustRemoteDesktop((await context.params).id, await readRouteJson(request, undefined, 1024))
  )
