import { runRouteHandler } from '@/server/http/route-handler'
import { readMachineTemplates } from '@/server/orchestrator/virtual-machines/provisioning-reads'

/** The templates the signed-in account may create machines from. */
export const GET = (request: Request) => runRouteHandler(() => readMachineTemplates(request.signal))
