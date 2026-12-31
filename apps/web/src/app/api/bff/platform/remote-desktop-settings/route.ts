import { requireAdmin } from '@/server/auth/authorization'
import { runRouteHandler } from '@/server/http/route-handler'
import { readRouteJson } from '@/server/http/route-input'
import { saveRemoteDesktopSettings } from '@/server/platform/remote-desktop-settings'

export const PATCH = (request: Request) =>
  runRouteHandler(async () => {
    await requireAdmin('api')
    return saveRemoteDesktopSettings(await readRouteJson(request))
  })
