import { runRouteHandler } from '@/server/http/route-handler'
import { readOptionalRouteJson } from '@/server/http/route-input'
import { mintRemoteDesktopSession } from '@/server/orchestrator/remote-desktops/sessions'

/** The address of a session is a secret for a minute, and a sign-in for longer: nothing on the way may keep the answer. */
export const POST = (request: Request, context: { params: Promise<{ id: string }> }) =>
  runRouteHandler(
    async () =>
      mintRemoteDesktopSession((await context.params).id, () => readOptionalRouteJson(request, { maxBytes: 1024 })),
    { headers: { 'Cache-Control': 'no-store' } }
  )
