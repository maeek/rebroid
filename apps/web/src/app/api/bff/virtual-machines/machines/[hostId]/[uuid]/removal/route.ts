import { runRouteHandler } from '@/server/http/route-handler'
import { readMachineRemovalPlan } from '@/server/orchestrator/virtual-machines/provisioning-reads'

/** The machine's disks, and which of them may be deleted with it. */
export const GET = (_request: Request, context: { params: Promise<{ hostId: string; uuid: string }> }) =>
  runRouteHandler(async () => {
    const { hostId, uuid } = await context.params
    return readMachineRemovalPlan(hostId, uuid)
  })
