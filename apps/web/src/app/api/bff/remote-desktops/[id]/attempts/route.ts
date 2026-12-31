import { runRouteHandler } from '@/server/http/route-handler'
import { readRemoteDesktopAttempts } from '@/server/orchestrator/remote-desktops/diagnostics'

export const GET = (_request: Request, context: { params: Promise<{ id: string }> }) =>
  runRouteHandler(async () => readRemoteDesktopAttempts((await context.params).id))
