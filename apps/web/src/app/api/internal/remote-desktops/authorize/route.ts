import { remoteDesktopAuthorizationHeaders } from '@rebroid/core/access/headers'
import { z } from 'zod'
import { checkOpenSession, signedInBrowser } from '@/server/auth/open-session'
import { internalOwnerUserId, internalRouteHeaders, runInternalRoute } from '@/server/http/internal-route'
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
    handle: async ({ userId, accountSessionId }) => {
      const session = await checkOpenSession(await signedInBrowser(), {
        userId,
        accountSessionId,
        revocation: 'remote-desktop',
        feature: 'feature.remote-desktops',
        allows: account => remoteDesktopAbilities(account.effectivePermissions, account.isPlatformAdmin).open
      })
      if (session.refusal) return session.refusal
      const access: RemoteDesktopAccess = {
        userId,
        accountSessionId,
        open: true,
        scope: session.account.isPlatformAdmin ? 'all' : 'owner'
      }
      return Response.json(access, { headers: internalRouteHeaders })
    }
  })
