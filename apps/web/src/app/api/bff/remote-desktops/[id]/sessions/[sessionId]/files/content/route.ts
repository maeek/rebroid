import { runResponseRouteHandler } from '@/server/http/route-handler'
import { downloadRemoteDesktopFile } from '@/server/orchestrator/remote-desktops/files'

export const GET = (request: Request, context: { params: Promise<{ id: string; sessionId: string }> }) =>
  runResponseRouteHandler(async () => {
    const { id, sessionId } = await context.params
    return downloadRemoteDesktopFile(id, sessionId, request)
  })
