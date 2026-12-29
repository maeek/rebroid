import { requireAdmin } from '@/server/auth/authorization'
import { runRouteHandler } from '@/server/http/route-handler'
import { readRouteJson } from '@/server/http/route-input'
import { saveMetricSettings } from '@/server/platform/metric-settings'

export const PATCH = (request: Request) =>
  runRouteHandler(async () => {
    await requireAdmin('api')
    return saveMetricSettings(await readRouteJson(request))
  })
