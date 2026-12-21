import { runRouteHandler } from '@/server/http/route-handler'
import { parseRouteInput, readRouteJson } from '@/server/http/route-input'
import { recentAppInput, rememberRecentApp } from '@/server/recent-apps/recent-app-access'
import { listVisibleRecentApps } from '@/server/recent-apps/service'

export const GET = () => runRouteHandler(listVisibleRecentApps)

/** Remembers a visit. A plain request, not a Server Action, so it never holds up the next navigation. */
export const POST = (request: Request) =>
  runRouteHandler(async () => {
    const { appId } = parseRouteInput(recentAppInput, await readRouteJson(request))
    await rememberRecentApp(appId)
    return null
  })
