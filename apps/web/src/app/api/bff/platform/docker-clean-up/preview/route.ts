import { runRouteHandler } from '@/server/http/route-handler'
import { previewCleanUp } from '@/server/platform/docker-clean-up'

export const GET = (request: Request) => runRouteHandler(() => previewCleanUp(request.signal))
