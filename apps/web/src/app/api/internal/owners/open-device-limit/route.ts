import { accountGroupsHeader } from '@rebroid/core/access/headers'
import { runtimeQuotaHeaderValues, runtimeQuotaHeaders } from '@rebroid/core/machines/runtime-quota'
import { userService } from '@/server/auth/user'
import {
  internalOwnerUserId,
  internalRouteHeaders,
  internalStatus,
  runInternalRoute
} from '@/server/http/internal-route'

/**
 * The orchestrator asks here for an owner's open-device limit and groups before it starts a device on its own, for example
 * after a backup stopped it. The limit comes back in the same header workflow authorization uses.
 */
export const GET = (request: Request) =>
  runInternalRoute(request, {
    input: () => internalOwnerUserId.safeParse(new URL(request.url).searchParams.get('ownerUserId')).data ?? null,
    handle: async ownerUserId => {
      const account = await userService.getUserById(ownerUserId)
      if (!account) return internalStatus(404)
      return new Response(null, {
        status: 204,
        headers: {
          ...internalRouteHeaders,
          [accountGroupsHeader]: account.groupIds.join(','),
          [runtimeQuotaHeaders.maxOpenApps]: 'unlimited',
          ...runtimeQuotaHeaderValues({ maxOpenApps: account.effectiveQuotas.maxOpenApps })
        }
      })
    }
  })
