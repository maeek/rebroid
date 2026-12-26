import { NextRequest } from 'next/server'
import { rejectCrossOriginRequest } from '@/server/http/csrf'
import { runRouteHandler } from '@/server/http/route-handler'
import { uploadRemoteDesktopFile } from '@/server/orchestrator/remote-desktops/files'

export const runtime = 'nodejs'

/** Outside the proxy, which would keep a copy of the body, so it checks the origin itself. */
export const POST = (request: NextRequest, context: { params: Promise<{ id: string; sessionId: string }> }) =>
  rejectCrossOriginRequest(request) ??
  runRouteHandler(async () => {
    const { id, sessionId } = await context.params
    return uploadRemoteDesktopFile(id, sessionId, request)
  })
