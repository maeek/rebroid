import { trustRemoteDesktopSchema } from '@rebroid/core/contracts/remote-desktops'
import 'server-only'
import { z } from 'zod'
import { PublicActionError } from '@/server/errors/public-action-error'
import { parseRouteInput } from '@/server/http/route-input'
import { mintForBrowserSession } from '@/server/orchestrator/browser-session-mint'
import { browserOriginSocketUrl } from '@/server/orchestrator/browser-stream-url'
import { remoteDesktopTarget } from '@/shared/model/machines/remote-desktop'
import { remoteDesktopAbilities } from '@/shared/permissions/remote-desktops'
import { recordRemoteDesktopEvent } from './audit'
import { authorizeRemoteDesktops } from './caller'
import { remoteDesktopsClient as client } from './client'
import { assertSameTarget, remoteDesktopSessionInput } from './target'
import type { RemoteDesktopIdentity, RemoteDesktopTicket } from '@/shared/contracts/remote-desktops'

const sessionPath = /^\/console\/remote\/sessions\/[0-9a-f-]{36}$/
const desktopId = (id: string) => parseRouteInput(z.uuid(), id, 'Invalid remote desktop.')

/**
 * Takes a session on a remote desktop for the browser. `readInput` says which computer the browser means, and whether to leave out the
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
  const minted = await mintForBrowserSession(
    {
      caller,
      kind: 'remote-desktop',
      stillAllowed: account => remoteDesktopAbilities(account.effectivePermissions, account.isPlatformAdmin).open,
      updating: {
        message: 'Access to remote desktops is being updated. Try again shortly.',
        messageKey: 'errors.remoteDesktops.accessUpdating'
      }
    },
    ({ sessionId }) => client.createSession(caller, id, { accountSessionId: sessionId, askSignIn })
  )

  // The browser opens this path on the console's own origin, so it is a session and nothing else.
  if (!sessionPath.test(minted.path)) {
    throw new PublicActionError('The remote desktop session is not available.', {
      code: 'upstream_error',
      status: 502,
      messageKey: 'errors.remoteDesktops.sessionUnavailable'
    })
  }
  const desktop = await client.get(caller, id)
  assertSameTarget(meant, remoteDesktopTarget(desktop))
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
