import { runRouteHandler } from '@/server/http/route-handler'
import { readMachineConnectionAttempts } from '@/server/orchestrator/virtual-machines/connections'

export const GET = (_request: Request, context: { params: Promise<{ hostId: string; uuid: string; id: string }> }) =>
  runRouteHandler(async () => {
    const { hostId, uuid, id } = await context.params
    return readMachineConnectionAttempts(hostId, uuid, id)
  })
