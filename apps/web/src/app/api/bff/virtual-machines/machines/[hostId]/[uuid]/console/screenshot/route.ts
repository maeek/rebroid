import { runRouteHandler } from '@/server/http/route-handler'
import { readMachineScreenshot } from '@/server/orchestrator/virtual-machines/reads'

export const GET = (request: Request, context: { params: Promise<{ hostId: string; uuid: string }> }) =>
  runRouteHandler(async () => {
    const { hostId, uuid } = await context.params
    return readMachineScreenshot(hostId, uuid, request.signal)
  })
