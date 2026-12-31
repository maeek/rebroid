import { runRouteHandler } from '@/server/http/route-handler'
import { checkRemoteDesktop } from '@/server/orchestrator/remote-desktops/diagnostics'

export const POST = (_request: Request, context: { params: Promise<{ id: string }> }) =>
  runRouteHandler(async () => checkRemoteDesktop((await context.params).id))
