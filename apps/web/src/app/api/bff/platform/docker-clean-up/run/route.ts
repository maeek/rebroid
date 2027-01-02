import { requireAdmin } from '@/server/auth/authorization'
import { runRouteHandler } from '@/server/http/route-handler'
import { readRouteJson } from '@/server/http/route-input'
import { readCleanUpRun, startCleanUp } from '@/server/platform/docker-clean-up'

const hostOf = (request: Request) => new URL(request.url).searchParams.get('host') ?? ''

export const GET = (request: Request) => runRouteHandler(() => readCleanUpRun(hostOf(request)))
export const POST = (request: Request) =>
  runRouteHandler(async () => {
    await requireAdmin('api')
    return startCleanUp(hostOf(request), await readRouteJson(request))
  })
