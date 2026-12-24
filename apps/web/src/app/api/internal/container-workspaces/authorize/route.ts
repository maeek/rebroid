import { workspaceAuthorizationHeaders } from '@rebroid/core/access/headers'
import { z } from 'zod'
import { mfaSetupRequired } from '@/server/auth/account-policy'
import { userService } from '@/server/auth/user'
import {
  internalOwnerUserId,
  internalRouteHeaders,
  internalStatus,
  runInternalRoute
} from '@/server/http/internal-route'
import { loadFeatureFlags } from '@/server/orchestrator/features'
import { findActiveAccountSessionById } from '@/server/persistence/account-sessions-repository'
import { hasPendingViewerRevocation } from '@/server/persistence/web-maintenance-repository'
import { isFeatureEffective } from '@/shared/model/features/feature-availability'
import { containerWorkspaceAbilities } from '@/shared/permissions/container-workspaces'
import type { WorkspaceStreamAccess } from '@rebroid/core/contracts/container-workspace-streams'

const targetSchema = z.object({
  userId: internalOwnerUserId,
  accountSessionId: z.uuid(),
  workspaceId: z.uuid()
})

/**
 * The orchestrator asks, for an open stream of a container workspace, whether its account is still signed in with the
 * same session and what it may do there. No browser is part of the request, so it names the session instead of a
 * cookie, and it does not count as activity of the account.
 *
 * The orchestrator takes a 5xx as no answer and anything else but a 200 as a refusal, which ends the stream for good.
 * So a failed read must not answer 403: it throws and becomes a 500.
 */
export const GET = (request: Request) =>
  runInternalRoute(request, {
    input: ({ headers }) =>
      targetSchema.safeParse({
        userId: headers.get(workspaceAuthorizationHeaders.user),
        accountSessionId: headers.get(workspaceAuthorizationHeaders.accountSession),
        workspaceId: headers.get(workspaceAuthorizationHeaders.workspace)
      }).data ?? null,
    handle: async ({ userId, accountSessionId }) => {
      const account = await userService.getUserById(userId)
      if (
        !account ||
        account.disabled ||
        account.passwordChangeRequired ||
        mfaSetupRequired(account) ||
        !findActiveAccountSessionById(accountSessionId, userId) ||
        hasPendingViewerRevocation(userId, 'container-workspace')
      ) {
        return internalStatus(403)
      }

      const features = await loadFeatureFlags()
      if (!features) return internalStatus(503)
      if (!isFeatureEffective(features, 'feature.container-workspaces')) return internalStatus(403)

      const { open, control } = containerWorkspaceAbilities(account.effectivePermissions, account.isPlatformAdmin)
      if (!open) return internalStatus(403)
      return Response.json({ userId, accountSessionId, rights: { control } } satisfies WorkspaceStreamAccess, {
        headers: internalRouteHeaders
      })
    }
  })
