import { runRouteHandler } from '@/server/http/route-handler'
import { previewCleanUp } from '@/server/platform/docker-clean-up'

export const GET = (request: Request) =>
  runRouteHandler(() => previewCleanUp(new URL(request.url).searchParams.get('host') ?? '', request.signal))
