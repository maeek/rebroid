import { z } from 'zod'
import { runRouteHandler } from '@/server/http/route-handler'
import { parseRouteInput } from '@/server/http/route-input'
import { getImageBuildJob } from '@/server/platform/image-build-service'

export const GET = (_request: Request, context: { params: Promise<{ jobId: string }> }) =>
  runRouteHandler(async () => {
    const { jobId } = await context.params
    return getImageBuildJob(parseRouteInput(z.uuid(), jobId))
  })
