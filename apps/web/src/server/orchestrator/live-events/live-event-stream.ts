import 'server-only'
import { isCurrentAccountSession } from '@/server/auth/account-sessions'
import { getCurrentSessionIdentity } from '@/server/auth/authorization'
import { userService } from '@/server/auth/user'
import { PublicActionError } from '@/server/errors/public-action-error'
import { browserStreamUrl } from '@/server/orchestrator/browser-stream-url'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { containerWorkspaceAbilities } from '@/shared/permissions/container-workspaces'
import { virtualMachineAbilities } from '@/shared/permissions/virtual-machines'
import { orchestratorLiveEventsClient as client } from './client'
import type { LiveEventsGrant, LiveEventStream } from '@/shared/contracts/live-events'
import type { PermissionMap } from '@/shared/permissions/permissions'

const grantFor = (userId: string, isPlatformAdmin: boolean, permissions: PermissionMap): LiveEventsGrant => ({
  userId,
  scope: isPlatformAdmin ? 'all' : 'owner',
  // Whether a feature is on is the orchestrator's to follow, on the open stream.
  feeds: [
    ...(virtualMachineAbilities(permissions, isPlatformAdmin).view ? (['feature.virtual-machines'] as const) : []),
    ...(containerWorkspaceAbilities(permissions, isPlatformAdmin).view
      ? (['feature.container-workspaces'] as const)
      : [])
  ]
})

const sameGrant = (left: LiveEventsGrant, right: LiveEventsGrant) => JSON.stringify(left) === JSON.stringify(right)

/**
 * Takes a token for the tab's live stream and the URL the browser opens with it. Every signed-in account has the
 * stream, whatever features are on. The account is read again after the token is made: a revocation in between has
 * passed already, so it would miss the token.
 */
export const createLiveEventStream = async (signal: AbortSignal): Promise<LiveEventStream> => {
  const user = await getCurrentUserContext('api')
  const identity = await getCurrentSessionIdentity()
  const grant = grantFor(user.ownerUserId, user.isPlatformAdmin, user.permissions)

  const { token } = await client.createToken(grant, signal)

  const account = await userService.getUserById(grant.userId)
  if (!account || !isCurrentAccountSession(account, identity)) {
    throw new PublicActionError('Sign in to continue.', { code: 'unauthenticated', status: 401 })
  }
  if (!sameGrant(grant, grantFor(account.id, account.isPlatformAdmin, account.effectivePermissions))) {
    throw new PublicActionError('Your access changed. Try again.', { code: 'conflict', status: 409 })
  }
  return { streamUrl: await browserStreamUrl('/events/ws', new URLSearchParams({ token })), token }
}
