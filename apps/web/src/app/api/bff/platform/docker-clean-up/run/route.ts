import { requireAdmin } from '@/server/auth/authorization'
import { runRouteHandler } from '@/server/http/route-handler'
import { readRouteJson } from '@/server/http/route-input'
import { readCleanUpRun, startCleanUp } from '@/server/platform/docker-clean-up'

export const GET = () => runRouteHandler(readCleanUpRun)
export const POST = (request: Request) =>
  runRouteHandler(async () => {
    await requireAdmin('api')
    return startCleanUp(await readRouteJson(request))
  })
