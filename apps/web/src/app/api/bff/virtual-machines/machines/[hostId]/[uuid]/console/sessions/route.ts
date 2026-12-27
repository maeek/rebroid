import { runRouteHandler } from '@/server/http/route-handler'
import { readOptionalRouteJson } from '@/server/http/route-input'
import { mintConsoleSession } from '@/server/orchestrator/virtual-machines/console-sessions'

/** The address of a session is a secret for a minute, and a sign-in for longer: nothing on the way may keep the answer. */
export const POST = (request: Request, context: { params: Promise<{ hostId: string; uuid: string }> }) =>
  runRouteHandler(
    async () => {
      const { hostId, uuid } = await context.params
      return mintConsoleSession(hostId, uuid, () => readOptionalRouteJson(request, { maxBytes: 1024 }))
    },
    { headers: { 'Cache-Control': 'no-store' } }
  )
