import { runRouteHandler } from '@/server/http/route-handler'
import { readApplicationLogs } from '@/server/orchestrator/applications/application-log-reads'
import type { ApplicationLogSource } from '@/server/orchestrator/applications/runtime-client'

type RouteContext = { params: Promise<{ id: string }> }

export const GET = (request: Request, context: RouteContext) => {
  const query = new URL(request.url).searchParams
  // The read validates the source; an invalid one is rejected there.
  const source = (query.get('source') ?? '') as ApplicationLogSource
  return runRouteHandler(
    async () =>
      readApplicationLogs(
        { id: (await context.params).id, source, tail: Number(query.get('tail') ?? 300) },
        { response: 'api', signal: request.signal }
      ),
    {
      fallbackMessage:
        source === 'adb'
          ? 'Could not read ADB logcat. Check the managed display service and retry.'
          : 'Could not read the application logs.'
    }
  )
}
