import { trustRemoteDesktopSchema } from '@rebroid/core/contracts/remote-desktops'
import 'server-only'
import { z } from 'zod'
import { isCurrentAccountSession } from '@/server/auth/account-sessions'
import { getCurrentSessionIdentity } from '@/server/auth/authorization'
import { userService } from '@/server/auth/user'
import { PublicActionError } from '@/server/errors/public-action-error'
import { parseRouteInput } from '@/server/http/route-input'
import { browserOriginSocketUrl } from '@/server/orchestrator/browser-stream-url'
import { hasPendingViewerRevocation } from '@/server/persistence/web-maintenance-repository'
import { revokeViewerSessionsForUsers } from '@/server/users/revoke-viewer-sessions'
import { remoteDesktopAbilities } from '@/shared/permissions/remote-desktops'
import { recordRemoteDesktopEvent } from './audit'
import { authorizeRemoteDesktops } from './caller'
import { remoteDesktopsClient as client } from './client'
import { assertSameTarget, remoteDesktopSessionInput } from './target'
import type { RemoteDesktopIdentity, RemoteDesktopTicket } from '@/shared/contracts/remote-desktops'

const sessionPath = /^\/console\/remote\/sessions\/[0-9a-f-]{36}$/
const desktopId = (id: string) => parseRouteInput(z.uuid(), id, 'Invalid remote desktop.')

const staleGrant = () =>
  new PublicActionError('Your access changed. Sign in again and retry.', {
    code: 'forbidden',
    status: 403,
    messageKey: 'errors.auth.accessChanged'
  })

const assertRevocationComplete = (userId: string) => {
  if (hasPendingViewerRevocation(userId, 'remote-desktop')) {
    throw new PublicActionError('Access to remote desktops is being updated. Try again shortly.', {
      code: 'upstream_unavailable',
      status: 503,
      messageKey: 'errors.remoteDesktops.accessUpdating'
    })
  }
}

/**
 * Takes a session on a remote desktop for the browser. The account, the feature, the permission and any pending
 * revocation are checked before the mint and again after it: a change in between answers 403 without the URL and closes
 * the session that was just minted. `readInput` says which computer the browser means, and whether to leave out the
 * saved sign-in. That one is the caller's own, so the answer must not be stored on the way.
 */
export const mintRemoteDesktopSession = async (
  idParam: string,
  readInput: () => Promise<unknown>
): Promise<RemoteDesktopTicket> => {
  const { user, caller } = await authorizeRemoteDesktops('open')
  const id = desktopId(idParam)
  const { askSignIn, ...meant } = parseRouteInput(
    remoteDesktopSessionInput,
    await readInput(),
    'Invalid remote desktop session.'
  )
  const identity = await getCurrentSessionIdentity()
  if (identity.userId !== caller.userId) throw staleGrant()
  assertRevocationComplete(caller.userId)

  const minted = await client.createSession(caller, id, { accountSessionId: identity.sessionId, askSignIn })

  const account = await userService.getUserById(caller.userId)
  if (
    !account ||
    account.disabled ||
    account.passwordChangeRequired ||
    (caller.scope === 'all') !== account.isPlatformAdmin ||
    !remoteDesktopAbilities(account.effectivePermissions, account.isPlatformAdmin).open ||
    !isCurrentAccountSession(account, identity) ||
    hasPendingViewerRevocation(caller.userId, 'remote-desktop')
  ) {
    await revokeViewerSessionsForUsers([caller.userId], undefined, 'remote-desktop').catch(() => undefined)
    throw staleGrant()
  }

  // The browser opens this path on the console's own origin, so it is a session and nothing else.
  if (!sessionPath.test(minted.path)) {
    throw new PublicActionError('The remote desktop session is not available.', {
      code: 'upstream_error',
      status: 502,
      messageKey: 'errors.remoteDesktops.sessionUnavailable'
    })
  }
  const desktop = await client.get(caller, id)
  assertSameTarget(meant, desktop)
  const url = await browserOriginSocketUrl(minted.path)
  recordRemoteDesktopEvent(user, 'open', desktop, { protocol: minted.protocol })
  return { url, expiresAt: minted.expiresAt, signIn: minted.signIn }
}

/** Trusts the certificate or host key the computer offered instead of the one remembered, as opening it needs. */
export const trustRemoteDesktop = async (idParam: string, input: unknown): Promise<RemoteDesktopIdentity> => {
  const { user, caller } = await authorizeRemoteDesktops('open')
  const id = desktopId(idParam)
  const { fingerprint } = parseRouteInput(trustRemoteDesktopSchema, input, 'Invalid fingerprint.')
  // Read first, so that the audit log names it and what it was trusted with before.
  const desktop = await client.get(caller, id)
  const identity = await client.trust(caller, id, fingerprint)
  recordRemoteDesktopEvent(user, 'trust', desktop, { fingerprint, previous: desktop.identity.pinned })
  return identity
}
