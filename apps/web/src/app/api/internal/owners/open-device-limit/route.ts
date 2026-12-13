import { runtimeQuotaHeaderValues, runtimeQuotaHeaders } from '@rebroid/core/android/runtime-quota'
import { z } from 'zod'
import { hasInternalSecret } from '@/server/auth/internal-secret'
import { userService } from '@/server/auth/user'

const ownerUserIdSchema = z.string().min(1).max(200)

/**
 * The orchestrator asks here for an owner's open-device limit before it starts a device on its own, for example
 * after a backup stopped it. The limit comes back in the same header workflow authorization uses.
 */
export const GET = async (request: Request) => {
  const headers = { 'Cache-Control': 'no-store' }
  if (!hasInternalSecret(request.headers)) return new Response(null, { status: 401, headers })
  const owner = ownerUserIdSchema.safeParse(new URL(request.url).searchParams.get('ownerUserId'))
  if (!owner.success) return new Response(null, { status: 400, headers })
  const account = await userService.getUserById(owner.data)
  if (!account) return new Response(null, { status: 404, headers })
  return new Response(null, {
    status: 204,
    headers: {
      ...headers,
      [runtimeQuotaHeaders.maxOpenApps]: 'unlimited',
      ...runtimeQuotaHeaderValues({ maxOpenApps: account.effectiveQuotas.maxOpenApps })
    }
  })
}
