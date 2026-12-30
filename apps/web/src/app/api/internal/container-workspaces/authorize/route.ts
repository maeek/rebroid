import { workspaceAuthorizationHeaders } from '@rebroid/core/access/headers'
import { z } from 'zod'
import { checkOpenSession, signedInById } from '@/server/auth/open-session'
import { internalOwnerUserId, internalRouteHeaders, runInternalRoute } from '@/server/http/internal-route'
import { containerWorkspaceAbilities } from '@/shared/permissions/container-workspaces'
import type { PublicUser } from '@/shared/contracts/auth-user'
import type { WorkspaceStreamAccess } from '@rebroid/core/contracts/container-workspace-streams'

const targetSchema = z.object({
  userId: internalOwnerUserId,
  accountSessionId: z.uuid(),
  workspaceId: z.uuid()
})

const abilitiesOf = ({ effectivePermissions, isPlatformAdmin }: PublicUser) =>
  containerWorkspaceAbilities(effectivePermissions, isPlatformAdmin)

/**
 * The orchestrator asks, for an open stream of a container workspace, whether its account is still signed in with the
 * same session and what it may do there. No browser is part of the request, so it names the session instead of a
 * cookie, and it does not count as activity of the account.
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
      const session = await checkOpenSession(await signedInById(userId, accountSessionId), {
        revocation: 'container-workspace',
        feature: 'feature.container-workspaces',
        allows: account => abilitiesOf(account).open
      })
      if (session.refusal) return session.refusal
      const { control } = abilitiesOf(session.account)
      return Response.json({ userId, accountSessionId, rights: { control } } satisfies WorkspaceStreamAccess, {
        headers: internalRouteHeaders
      })
    }
  })
