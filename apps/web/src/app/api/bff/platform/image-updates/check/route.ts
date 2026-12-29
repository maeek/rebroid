import { runRouteHandler } from '@/server/http/route-handler'
import { checkImageUpdates } from '@/server/orchestrator/platform/container-updates'

export const POST = (request: Request) =>
  runRouteHandler(() => checkImageUpdates(request.signal), { fallbackMessage: 'Could not check for updates.' })
