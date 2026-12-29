import { requireAdmin } from '@/server/auth/authorization'
import { runRouteHandler } from '@/server/http/route-handler'
import { readRouteJson } from '@/server/http/route-input'
import { saveCleanUpSettings } from '@/server/platform/docker-clean-up'

export const PATCH = (request: Request) =>
  runRouteHandler(async () => {
    await requireAdmin('api')
    return saveCleanUpSettings(await readRouteJson(request))
  })
