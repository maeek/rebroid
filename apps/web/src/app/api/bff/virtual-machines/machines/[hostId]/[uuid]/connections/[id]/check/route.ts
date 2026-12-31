import { runRouteHandler } from '@/server/http/route-handler'
import { checkMachineConnection } from '@/server/orchestrator/virtual-machines/connections'

export const POST = (_request: Request, context: { params: Promise<{ hostId: string; uuid: string; id: string }> }) =>
  runRouteHandler(async () => {
    const { hostId, uuid, id } = await context.params
    return checkMachineConnection(hostId, uuid, id)
  })
