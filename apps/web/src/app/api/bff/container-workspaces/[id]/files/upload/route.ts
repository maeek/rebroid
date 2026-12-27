import { NextRequest } from 'next/server'
import { rejectCrossOriginRequest } from '@/server/http/csrf'
import { runRouteHandler } from '@/server/http/route-handler'
import { uploadContainerWorkspaceFile } from '@/server/orchestrator/container-workspaces/files'

export const runtime = 'nodejs'

/** Outside the proxy, which would keep a copy of the body, so it checks the origin itself. */
export const POST = (request: NextRequest, context: { params: Promise<{ id: string }> }) =>
  rejectCrossOriginRequest(request) ??
  runRouteHandler(async () => uploadContainerWorkspaceFile((await context.params).id, request))
