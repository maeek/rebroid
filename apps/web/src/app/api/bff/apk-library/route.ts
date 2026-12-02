import { runRouteHandler } from '@/server/http/route-handler'
import { readRouteJson } from '@/server/http/route-input'
import { loadApkLibrary, mutateApkLibrary } from '@/server/orchestrator/applications/apk-library'

export const GET = () => runRouteHandler(loadApkLibrary)
export const POST = (request: Request) => runRouteHandler(() => mutateApkLibrary(() => readRouteJson(request)))
