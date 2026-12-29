import { requireAdmin } from '@/server/auth/authorization'
import { runRouteHandler } from '@/server/http/route-handler'
import { readRouteJson } from '@/server/http/route-input'
import { readStorage, saveStorageSettings } from '@/server/platform/storage'

export const GET = () => runRouteHandler(readStorage)

export const PATCH = (request: Request) =>
  runRouteHandler(async () => {
    await requireAdmin('api')
    return saveStorageSettings(await readRouteJson(request))
  })
