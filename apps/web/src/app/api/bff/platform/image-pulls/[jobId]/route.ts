import { runRouteHandler } from '@/server/http/route-handler'
import { readImagePull } from '@/server/orchestrator/platform/image-pulls'

export const GET = (request: Request, context: { params: Promise<{ jobId: string }> }) =>
  runRouteHandler(async () =>
    readImagePull({
      jobId: (await context.params).jobId,
      replacesId: new URL(request.url).searchParams.get('replaces')
    })
  )
