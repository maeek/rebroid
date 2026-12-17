import { runRouteHandler } from '@/server/http/route-handler'
import { createVirtualMachineEventStream } from '@/server/orchestrator/virtual-machines/events'

export const POST = (request: Request) => runRouteHandler(() => createVirtualMachineEventStream(request.signal))
