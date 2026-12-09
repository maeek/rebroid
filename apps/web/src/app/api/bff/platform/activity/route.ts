import { runRouteHandler } from '@/server/http/route-handler'
import { getPlatformActivity } from '@/server/platform/activity-query'

export const GET = () => runRouteHandler(getPlatformActivity)
