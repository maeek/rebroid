import { runRouteHandler } from '@/server/http/route-handler'
import { readPlatformVolumesGrid } from '@/server/orchestrator/platform/volume-reads'
import { platformGridQueryFromSearchParams } from '@/shared/model/platform/platform-grid-search'

/** Polled while sizes are measured: a route read, so it never queues behind the page's Server Actions. */
export const GET = (request: Request) =>
  runRouteHandler(() =>
    readPlatformVolumesGrid(platformGridQueryFromSearchParams(Object.fromEntries(new URL(request.url).searchParams)), {
      response: 'api',
      signal: request.signal
    })
  )
