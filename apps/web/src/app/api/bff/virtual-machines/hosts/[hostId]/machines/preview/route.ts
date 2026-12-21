import { runRouteHandler } from '@/server/http/route-handler'
import { readRouteJson } from '@/server/http/route-input'
import { previewNewMachineXml } from '@/server/orchestrator/virtual-machines/provisioning-reads'

/** The domain XML a recipe makes, before anything is created. */
export const POST = (request: Request, context: { params: Promise<{ hostId: string }> }) =>
  runRouteHandler(async () => previewNewMachineXml((await context.params).hostId, await readRouteJson(request)))
