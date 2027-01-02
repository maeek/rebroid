import { runRouteHandler } from '@/server/http/route-handler'
import { readZoneDirectory } from '@/server/orchestrator/zones/reads'

/** The zones and everything that can be in one, for the forms that choose zones. */
export const GET = () => runRouteHandler(readZoneDirectory)
