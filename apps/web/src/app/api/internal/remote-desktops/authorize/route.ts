import { remoteDesktopAuthorizationHeaders } from '@rebroid/core/access/headers'
import { z } from 'zod'
import { isCurrentAccountSession } from '@/server/auth/account-sessions'
import { getCurrentSessionIdentity, getCurrentUser } from '@/server/auth/authorization'
import {
  internalOwnerUserId,
  internalRouteHeaders,
  internalStatus,
  runInternalRoute
} from '@/server/http/internal-route'
import { loadFeatureFlags } from '@/server/orchestrator/features'
import { hasPendingViewerRevocation } from '@/server/persistence/web-maintenance-repository'
import { isFeatureEffective } from '@/shared/model/features/feature-availability'
import { remoteDesktopAbilities } from '@/shared/permissions/remote-desktops'
import type { RemoteDesktopAccess } from '@rebroid/core/contracts/remote-desktops'

const targetSchema = z.object({
  userId: internalOwnerUserId,
  accountSessionId: z.uuid(),
  desktopId: z.uuid()
})

/**
 * The orchestrator asks, for a browser opening a remote desktop and again while it is open, who the browser's sign-in
 * is and whether it may open one. The orchestrator compares the answer with the session it minted, and the owner of the
 * remote desktop with the scope.
 *
 * It takes a 5xx as no answer and anything else but a 200 as a refusal, which ends the session for good. So a failed
 * read must not answer 403: one that throws becomes a 500, and a signed-out browser the redirect to the sign-in page.
 */
export const GET = (request: Request) =>
  runInternalRoute(request, {
    input: ({ headers }) => {
      const target = targetSchema.safeParse({
        userId: headers.get(remoteDesktopAuthorizationHeaders.user),
        accountSessionId: headers.get(remoteDesktopAuthorizationHeaders.accountSession),
        desktopId: headers.get(remoteDesktopAuthorizationHeaders.desktop)
      })
      return target.success ? target.data : null
    },
    handle: async target => {
      const [account, identity] = await Promise.all([getCurrentUser(), getCurrentSessionIdentity()])
      if (
        account.id !== target.userId ||
        identity.sessionId !== target.accountSessionId ||
        hasPendingViewerRevocation(account.id, 'remote-desktop') ||
        !isCurrentAccountSession(account, identity) ||
        !remoteDesktopAbilities(account.effectivePermissions, account.isPlatformAdmin).open
      ) {
        return internalStatus(403)
      }

      const features = await loadFeatureFlags()
      if (!features) return internalStatus(503)
      if (!isFeatureEffective(features, 'feature.remote-desktops')) return internalStatus(403)

      const access: RemoteDesktopAccess = {
        userId: account.id,
        accountSessionId: identity.sessionId,
        open: true,
        scope: account.isPlatformAdmin ? 'all' : 'owner'
      }
      return Response.json(access, { headers: internalRouteHeaders })
    }
  })
