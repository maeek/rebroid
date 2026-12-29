import { runRouteHandler } from '@/server/http/route-handler'
import { checkContainerUpdates } from '@/server/orchestrator/platform/container-updates'

export const POST = (request: Request) =>
  runRouteHandler(() => checkContainerUpdates(request.signal), { fallbackMessage: 'Could not check for updates.' })
