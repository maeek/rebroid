import { requireAdmin } from '@/server/auth/authorization'
import { runRouteHandler } from '@/server/http/route-handler'
import { readRouteJson } from '@/server/http/route-input'
import { readDockerOperationLimits, saveDockerOperationLimits } from '@/server/platform/docker-operation-settings'

export const GET = () => runRouteHandler(readDockerOperationLimits)
export const PATCH = (request: Request) =>
  runRouteHandler(async () => {
    await requireAdmin('api')
    return saveDockerOperationLimits(await readRouteJson(request))
  })
