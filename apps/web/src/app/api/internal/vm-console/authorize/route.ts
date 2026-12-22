import { vmConsoleAuthorizationHeaders } from '@rebroid/core/access/headers'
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
import { canOpenVmConsole, vmConsoleCapabilitiesFor } from '@/shared/permissions/vm-console'

const targetSchema = z.object({
  userId: internalOwnerUserId,
  hostId: z.string().min(1).max(200),
  machineId: z.uuid()
})

/**
 * The orchestrator asks, for a browser opening a virtual machine console, who the browser's session is and what
 * it may do there. The orchestrator compares the answer with the session it minted.
 *
 * It takes a 5xx as no answer and anything else but a 200 as a refusal, which ends the console for good. So a failed
 * read must not answer 403: one that throws becomes a 500, and a signed-out browser the redirect to the sign-in page.
 */
export const GET = (request: Request) =>
  runInternalRoute(request, {
    input: ({ headers }) => {
      const target = targetSchema.safeParse({
        userId: headers.get(vmConsoleAuthorizationHeaders.user),
        hostId: headers.get(vmConsoleAuthorizationHeaders.host),
        machineId: headers.get(vmConsoleAuthorizationHeaders.machine)
      })
      return target.success ? target.data : null
    },
    handle: async target => {
      const [account, identity] = await Promise.all([getCurrentUser(), getCurrentSessionIdentity()])
      if (
        account.id !== target.userId ||
        hasPendingViewerRevocation(account.id, 'vm-console') ||
        !isCurrentAccountSession(account, identity) ||
        !canOpenVmConsole(account.effectivePermissions)
      ) {
        return internalStatus(403)
      }

      const features = await loadFeatureFlags()
      if (!features) return internalStatus(503)
      if (!isFeatureEffective(features, 'feature.virtual-machines')) return internalStatus(403)

      return Response.json(
        {
          userId: account.id,
          accountSessionId: identity.sessionId,
          capabilities: vmConsoleCapabilitiesFor(account.effectivePermissions)
        },
        { headers: internalRouteHeaders }
      )
    }
  })
