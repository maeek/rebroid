import { runRouteHandler } from '@/server/http/route-handler'
import { listConnectionFiles, type ConnectionSessionParams } from '@/server/orchestrator/virtual-machines/connections'

export const GET = (request: Request, context: { params: Promise<ConnectionSessionParams> }) =>
  runRouteHandler(async () => listConnectionFiles(await context.params, request))
