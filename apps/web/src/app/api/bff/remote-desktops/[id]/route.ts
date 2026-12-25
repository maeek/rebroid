import { runRouteHandler } from '@/server/http/route-handler'
import { readRemoteDesktop } from '@/server/orchestrator/remote-desktops/reads'

export const GET = (_request: Request, context: { params: Promise<{ id: string }> }) =>
  runRouteHandler(async () => readRemoteDesktop((await context.params).id))
