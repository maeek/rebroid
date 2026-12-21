import { runRouteHandler } from '@/server/http/route-handler'
import { readRouteJson } from '@/server/http/route-input'
import { readPulses } from '@/server/orchestrator/virtual-machines/reads'

/** Recent CPU and memory of the machines and hosts on screen. A read sent as POST, since it names many machines. */
export const POST = (request: Request) =>
  runRouteHandler(async () => readPulses(await readRouteJson(request, undefined, 16 * 1024)))
