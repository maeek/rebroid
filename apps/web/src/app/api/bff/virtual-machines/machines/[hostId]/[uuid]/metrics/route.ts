import { runRouteHandler } from '@/server/http/route-handler'
import { readMachineMetrics } from '@/server/orchestrator/virtual-machines/reads'

type RouteContext = { params: Promise<{ hostId: string; uuid: string }> }

export const GET = (request: Request, context: RouteContext) =>
  runRouteHandler(async () => {
    const { hostId, uuid } = await context.params
    const range = new URL(request.url).searchParams.get('range') ?? undefined
    return readMachineMetrics(hostId, uuid, { range }, request.signal)
  })
