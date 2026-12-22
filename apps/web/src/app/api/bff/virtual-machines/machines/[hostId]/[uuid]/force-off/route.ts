import { runRouteHandler } from '@/server/http/route-handler'
import { forceOffMachine } from '@/server/orchestrator/virtual-machines/force-off'

/** A route, because the browser runs Server Actions one after another: this one ends an action that hangs. */
export const POST = (_request: Request, context: { params: Promise<{ hostId: string; uuid: string }> }) =>
  runRouteHandler(
    async () => {
      const { hostId, uuid } = await context.params
      return forceOffMachine(hostId, uuid)
    },
    { fallbackMessage: 'Could not force off the virtual machine.' }
  )
