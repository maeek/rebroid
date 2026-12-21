import { runRouteHandler } from '@/server/http/route-handler'
import { readMachineDeviceOptions } from '@/server/orchestrator/virtual-machines/reads'

export const GET = (_request: Request, context: { params: Promise<{ hostId: string; uuid: string }> }) =>
  runRouteHandler(async () => {
    const { hostId, uuid } = await context.params
    return readMachineDeviceOptions(hostId, uuid)
  })
