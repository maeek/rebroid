import { runRouteHandler } from '@/server/http/route-handler'
import { readPlatformVolumes } from '@/server/orchestrator/platform/inventory-reads'

/** Polled while sizes are measured: a route read, so it never queues behind the page's Server Actions. */
export const GET = (request: Request) =>
  runRouteHandler(() => readPlatformVolumes({ response: 'api', signal: request.signal }))
