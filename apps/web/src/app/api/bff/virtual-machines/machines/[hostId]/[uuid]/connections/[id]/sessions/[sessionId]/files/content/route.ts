import { runResponseRouteHandler } from '@/server/http/route-handler'
import {
  downloadConnectionFile,
  type ConnectionSessionParams
} from '@/server/orchestrator/virtual-machines/connections'

export const GET = (request: Request, context: { params: Promise<ConnectionSessionParams> }) =>
  runResponseRouteHandler(async () => downloadConnectionFile(await context.params, request))
