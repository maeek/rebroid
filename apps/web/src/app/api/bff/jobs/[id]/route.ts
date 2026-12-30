import { runRouteHandler } from '@/server/http/route-handler'
import { readJob } from '@/server/orchestrator/jobs/reads'

export const GET = (_request: Request, context: { params: Promise<{ id: string }> }) =>
  runRouteHandler(async () => readJob(await context.params), { headers: { 'cache-control': 'no-store' } })
