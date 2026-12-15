import { requireAdmin } from '@/server/auth/authorization'
import { runRouteHandler } from '@/server/http/route-handler'
import { readRouteJson } from '@/server/http/route-input'
import { saveLogLevels } from '@/server/platform/log-level-settings'

export const PATCH = (request: Request) =>
  runRouteHandler(async () => {
    await requireAdmin('api')
    return saveLogLevels(await readRouteJson(request))
  })
