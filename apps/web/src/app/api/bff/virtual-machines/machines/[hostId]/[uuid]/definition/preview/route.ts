import { runRouteHandler } from '@/server/http/route-handler'
import { readRouteJson } from '@/server/http/route-input'
import { previewMachineDefinition } from '@/server/orchestrator/virtual-machines/reads'

/** A domain XML can reach 1 MiB, and its JSON encoding a little more. */
const maxPreviewBytes = 2 * 1024 * 1024

export const POST = (request: Request, context: { params: Promise<{ hostId: string; uuid: string }> }) =>
  runRouteHandler(async () => {
    const { hostId, uuid } = await context.params
    return previewMachineDefinition(hostId, uuid, await readRouteJson(request, undefined, maxPreviewBytes))
  })
