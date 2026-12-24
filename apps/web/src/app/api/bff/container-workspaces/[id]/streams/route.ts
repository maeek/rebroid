import { requestOrigin } from '@/server/http/csrf'
import { runRouteHandler } from '@/server/http/route-handler'
import { streamOrigin } from '@/server/http/stream-origin'
import { mintWorkspaceStream } from '@/server/orchestrator/container-workspaces/streams'
import type { NextRequest } from 'next/server'

/** A ticket for the screen of a workspace. It is a secret for a minute: nothing on the way may keep the answer. */
export const POST = (request: NextRequest, context: { params: Promise<{ id: string }> }) =>
  runRouteHandler(async () => mintWorkspaceStream((await context.params).id, streamOrigin(requestOrigin(request))), {
    headers: { 'Cache-Control': 'no-store' }
  })
