import { runRouteHandler } from '@/server/http/route-handler'
import { listRemoteDesktopFiles } from '@/server/orchestrator/remote-desktops/files'

export const GET = (request: Request, context: { params: Promise<{ id: string; sessionId: string }> }) =>
  runRouteHandler(async () => {
    const { id, sessionId } = await context.params
    return listRemoteDesktopFiles(id, sessionId, request)
  })
