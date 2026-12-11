import { runRouteHandler } from '@/server/http/route-handler'
import { searchWorkspace } from '@/server/search/workspace-search'

export const GET = async (request: Request) => {
  const response = await runRouteHandler(() => searchWorkspace(new URL(request.url).searchParams))
  response.headers.set('Cache-Control', 'private, no-store')
  return response
}
