import { runRouteHandler } from '@/server/http/route-handler'
import { readCreationOptions } from '@/server/orchestrator/virtual-machines/provisioning-reads'

/** What the host offers a new machine: presets, pools, images and networks. */
export const GET = (request: Request, context: { params: Promise<{ hostId: string }> }) =>
  runRouteHandler(async () => readCreationOptions((await context.params).hostId, request.signal))
