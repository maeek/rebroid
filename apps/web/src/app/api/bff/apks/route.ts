import { runRouteHandler } from '@/server/http/route-handler'
import { readSelectableApks } from '@/server/orchestrator/applications/apk-library'

export const GET = (request: Request) =>
  runRouteHandler(() => readSelectableApks(new URL(request.url).searchParams.get('id')))
