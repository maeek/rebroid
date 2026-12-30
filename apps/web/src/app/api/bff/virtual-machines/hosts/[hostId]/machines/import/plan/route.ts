import { runRouteHandler } from '@/server/http/route-handler'
import { readRouteJson } from '@/server/http/route-input'
import { planVirtualMachineImport } from '@/server/orchestrator/virtual-machines/provisioning-reads'

/** The longest XML takes up to twice its characters once it is in JSON. */
const maxBytes = 2 * 1024 * 1024

/** What a domain XML becomes on the host, before anything is created. */
export const POST = (request: Request, context: { params: Promise<{ hostId: string }> }) =>
  runRouteHandler(async () =>
    planVirtualMachineImport(
      (await context.params).hostId,
      await readRouteJson(request, undefined, maxBytes),
      request.signal
    )
  )
