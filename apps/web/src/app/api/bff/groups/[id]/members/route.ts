import { runRouteHandler } from '@/server/http/route-handler'
import { readGroupMembers } from '@/server/users/glance-reads'

type RouteContext = { params: Promise<{ id: string }> }

export const GET = (_request: Request, context: RouteContext) =>
  runRouteHandler(async () => readGroupMembers((await context.params).id))
