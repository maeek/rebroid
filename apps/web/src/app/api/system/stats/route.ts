import { assertPlatformAdmin, getCurrentUser } from '@/server/auth/authorization'
import { runResponseRouteHandler } from '@/server/http/route-handler'
import { getSystemStats } from '@/server/platform/system-stats'

export const dynamic = 'force-dynamic'

export const GET = () =>
  runResponseRouteHandler(async () => {
    assertPlatformAdmin(await getCurrentUser('api'))

    return Response.json(getSystemStats(), { headers: { 'Cache-Control': 'no-store' } })
  })
