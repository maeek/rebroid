import 'server-only'
import { z } from 'zod'
import { isCurrentAccountSession } from '@/server/auth/account-sessions'
import { getCurrentSessionIdentity } from '@/server/auth/authorization'
import { userService } from '@/server/auth/user'
import { PublicActionError } from '@/server/errors/public-action-error'
import { parseRouteInput } from '@/server/http/route-input'
import { hasPendingViewerRevocation } from '@/server/persistence/web-maintenance-repository'
import { revokeViewerSessionsForUsers } from '@/server/users/revoke-viewer-sessions'
import { containerWorkspaceAbilities } from '@/shared/permissions/container-workspaces'
import { recordWorkspaceEvent } from './audit'
import { authorizeContainerWorkspaces } from './caller'
import { containerWorkspacesClient as client } from './client'
import type { ContainerWorkspaceStream } from '@/shared/contracts/container-workspaces'

const staleGrant = () =>
  new PublicActionError('Your access changed. Sign in again and retry.', {
    code: 'forbidden',
    status: 403,
    messageKey: 'errors.auth.accessChanged'
  })

const assertRevocationComplete = (userId: string) => {
  if (hasPendingViewerRevocation(userId, 'container-workspace')) {
    throw new PublicActionError('Access to containers is being updated. Try again shortly.', {
      code: 'upstream_unavailable',
      status: 503,
      messageKey: 'errors.containerWorkspaces.accessUpdating'
    })
  }
}

/**
 * Takes a ticket for the screen of a workspace. `streamOrigin` is where the browser opens it, or null when its
 * address has none.
 *
 * The account, the feature, the permission and any pending revocation are checked before the mint and again after it:
 * a change in between answers 403 without the ticket and withdraws it.
 */
export const mintWorkspaceStream = async (
  idParam: string,
  streamOrigin: string | null
): Promise<ContainerWorkspaceStream> => {
  const { user, caller, abilities } = await authorizeContainerWorkspaces('open')
  const id = parseRouteInput(z.uuid(), idParam, 'Invalid container.')
  const identity = await getCurrentSessionIdentity()
  if (identity.userId !== caller.userId) throw staleGrant()
  assertRevocationComplete(caller.userId)
  if (!streamOrigin) {
    throw new PublicActionError('Container screens need HTTPS and a stream address, and this address has none.', {
      code: 'conflict',
      status: 409,
      messageKey: 'errors.containerWorkspaces.streamOriginUnavailable'
    })
  }

  const rights = { control: abilities.control }
  const minted = await client.createStream(caller, id, { streamOrigin, accountSessionId: identity.sessionId, rights })

  const account = await userService.getUserById(caller.userId)
  const current = account && containerWorkspaceAbilities(account.effectivePermissions, account.isPlatformAdmin)
  if (
    !account ||
    !current ||
    account.disabled ||
    account.passwordChangeRequired ||
    (caller.scope === 'all') !== account.isPlatformAdmin ||
    !current.open ||
    (rights.control && !current.control) ||
    !isCurrentAccountSession(account, identity) ||
    hasPendingViewerRevocation(caller.userId, 'container-workspace')
  ) {
    await revokeViewerSessionsForUsers([caller.userId], undefined, 'container-workspace').catch(() => undefined)
    throw staleGrant()
  }

  // The path goes into the address of a frame, so it is this one and nothing else the orchestrator might answer.
  if (minted.path !== `/w/${id}/`) {
    throw new PublicActionError('The screen of the container is not available.', {
      code: 'upstream_error',
      status: 502,
      messageKey: 'errors.containerWorkspaces.streamUnavailable'
    })
  }
  recordWorkspaceEvent(user, 'open', { id }, rights)
  return {
    frameUrl: `${streamOrigin}${minted.path}`,
    ticket: minted.ticket,
    rights,
    offers: minted.offers,
    expiresAt: minted.expiresAt
  }
}
