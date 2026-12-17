import { runRouteHandler } from '@/server/http/route-handler'
import { readStoragePools } from '@/server/orchestrator/virtual-machines/reads'

export const GET = (_request: Request, context: { params: Promise<{ hostId: string }> }) =>
  runRouteHandler(async () => readStoragePools((await context.params).hostId))
