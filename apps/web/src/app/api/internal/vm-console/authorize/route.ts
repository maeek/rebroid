import { vmConsoleAuthorizationHeaders } from '@rebroid/core/access/headers'
import { z } from 'zod'
import { checkOpenSession, signedInBrowser } from '@/server/auth/open-session'
import { internalOwnerUserId, internalRouteHeaders, runInternalRoute } from '@/server/http/internal-route'
import { canOpenVmConsole, vmConsoleCapabilitiesFor } from '@/shared/permissions/vm-console'

const targetSchema = z.object({
  userId: internalOwnerUserId,
  hostId: z.string().min(1).max(200),
  machineId: z.uuid()
})

/**
 * The orchestrator asks, for a browser opening a virtual machine console, who the browser's session is and what
 * it may do there. The orchestrator compares the answer with the session it minted.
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
    handle: async ({ userId }) => {
      const session = await checkOpenSession(await signedInBrowser(), {
        userId,
        revocation: 'vm-console',
        feature: 'feature.virtual-machines',
        allows: account => canOpenVmConsole(account.effectivePermissions)
      })
      if (session.refusal) return session.refusal
      return Response.json(
        {
          userId,
          accountSessionId: session.accountSessionId,
          capabilities: vmConsoleCapabilitiesFor(session.account.effectivePermissions)
        },
        { headers: internalRouteHeaders }
      )
    }
  })
