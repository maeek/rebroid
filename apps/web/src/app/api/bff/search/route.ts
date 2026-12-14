import { runRouteHandler } from '@/server/http/route-handler'
import { searchWorkspace } from '@/server/search/workspace-search'

export const GET = (request: Request) =>
  runRouteHandler(() => searchWorkspace(new URL(request.url).searchParams), {
    headers: { 'Cache-Control': 'private, no-store' }
  })
