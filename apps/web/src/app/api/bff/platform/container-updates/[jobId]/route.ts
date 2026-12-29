import { runRouteHandler } from '@/server/http/route-handler'
import { readContainerUpdate } from '@/server/orchestrator/platform/container-updates'

export const GET = (request: Request, context: { params: Promise<{ jobId: string }> }) =>
  runRouteHandler(
    async () =>
      readContainerUpdate(
        {
          hostId: new URL(request.url).searchParams.get('host') ?? '',
          jobId: (await context.params).jobId
        },
        request.signal
      ),
    { fallbackMessage: 'Could not read the progress of the update.' }
  )
