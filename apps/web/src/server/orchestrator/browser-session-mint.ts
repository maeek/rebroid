import 'server-only'
import { isCurrentAccountSession } from '@/server/auth/account-sessions'
import { getCurrentSessionIdentity } from '@/server/auth/authorization'
import { userService } from '@/server/auth/user'
import { PublicActionError } from '@/server/errors/public-action-error'
import { hasPendingViewerRevocation, type ViewerRevocationKind } from '@/server/persistence/web-maintenance-repository'
import { revokeViewerSessionsForUsers } from '@/server/users/revoke-viewer-sessions'
import type { MessageKey } from '@/i18n/message-key'

type Account = NonNullable<Awaited<ReturnType<typeof userService.getUserById>>>
type SessionIdentity = Awaited<ReturnType<typeof getCurrentSessionIdentity>>

interface BrowserSessionGrant {
  caller: { userId: string; scope: 'all' | 'owner' }
  kind: ViewerRevocationKind
  /** Whether the account, read again after the mint, may still do what the session allows. */
  stillAllowed: (account: Account) => boolean
  /** While a revocation of the account is on its way to the orchestrator. */
  updating: { message: string; messageKey: MessageKey }
  /** When the access changed. The default asks to sign in again. */
  stale?: { message: string; messageKey: MessageKey }
}

const accessChanged: NonNullable<BrowserSessionGrant['stale']> = {
  message: 'Your access changed. Sign in again and retry.',
  messageKey: 'errors.auth.accessChanged'
}

/**
 * Takes a session on a machine for the browser. The account, its permission and any pending revocation are checked
 * before the mint and again after it: a change in between answers 403 without what was minted, and closes it.
 *
 * Authorize the caller first, which checks the feature and the permission.
 */
export const mintForBrowserSession = async <Minted>(
  { caller, kind, stillAllowed, updating, stale = accessChanged }: BrowserSessionGrant,
  mint: (identity: SessionIdentity) => Promise<Minted>
): Promise<Minted> => {
  const staleGrant = () =>
    new PublicActionError(stale.message, { code: 'forbidden', status: 403, messageKey: stale.messageKey })

  const identity = await getCurrentSessionIdentity()
  if (identity.userId !== caller.userId) throw staleGrant()
  if (hasPendingViewerRevocation(caller.userId, kind)) {
    throw new PublicActionError(updating.message, {
      code: 'upstream_unavailable',
      status: 503,
      messageKey: updating.messageKey
    })
  }

  const minted = await mint(identity)

  const account = await userService.getUserById(caller.userId)
  if (
    !account ||
    account.disabled ||
    account.passwordChangeRequired ||
    (caller.scope === 'all') !== account.isPlatformAdmin ||
    !stillAllowed(account) ||
    !isCurrentAccountSession(account, identity) ||
    hasPendingViewerRevocation(caller.userId, kind)
  ) {
    await revokeViewerSessionsForUsers([caller.userId], undefined, kind).catch(() => undefined)
    throw staleGrant()
  }
  return minted
}
