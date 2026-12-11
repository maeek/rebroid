import { getCurrentUser } from '@/server/auth/authorization'
import { PublicActionError } from '@/server/errors/public-action-error'
import { runResponseRouteHandler } from '@/server/http/route-handler'
import { getSystemStats } from '@/server/system/system-stats'

export const dynamic = 'force-dynamic'

export const GET = () =>
  runResponseRouteHandler(async () => {
    const user = await getCurrentUser('api')
    if (!user.isPlatformAdmin) {
      throw new PublicActionError('Administrator access is required.', { code: 'forbidden', status: 403 })
    }

    return Response.json(getSystemStats(), { headers: { 'Cache-Control': 'no-store' } })
  })
