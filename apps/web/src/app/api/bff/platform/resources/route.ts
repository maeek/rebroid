import { runRouteHandler } from '@/server/http/route-handler'
import { getSystemResources } from '@/server/platform/queries'

export const GET = (request: Request) => runRouteHandler(() => getSystemResources(request.signal))
