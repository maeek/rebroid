import { runRouteHandler } from '@/server/http/route-handler'
import { readOptionalRouteJson } from '@/server/http/route-input'
import { mintMachineConnectionSession } from '@/server/orchestrator/virtual-machines/connections'

/** The address of a session is a secret for a minute, and a sign-in for longer: nothing on the way may keep the answer. */
export const POST = (request: Request, context: { params: Promise<{ hostId: string; uuid: string; id: string }> }) =>
  runRouteHandler(
    async () => {
      const { hostId, uuid, id } = await context.params
      return mintMachineConnectionSession(hostId, uuid, id, () => readOptionalRouteJson(request, { maxBytes: 1024 }))
    },
    { headers: { 'Cache-Control': 'no-store' } }
  )
