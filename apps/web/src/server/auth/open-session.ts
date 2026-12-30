import 'server-only'
import { mfaSetupRequired } from '@/server/auth/account-policy'
import { isCurrentAccountSession } from '@/server/auth/account-sessions'
import { getCurrentSessionIdentity, getCurrentUser } from '@/server/auth/authorization'
import { userService } from '@/server/auth/user'
import { internalStatus } from '@/server/http/internal-route'
import { loadFeatureFlags } from '@/server/orchestrator/features'
import { findActiveAccountSessionById } from '@/server/persistence/account-sessions-repository'
import { hasPendingViewerRevocation, type ViewerRevocationKind } from '@/server/persistence/web-maintenance-repository'
import { isFeatureEffective } from '@/shared/model/features/feature-availability'
import type { PublicUser } from '@/shared/contracts/auth-user'
import type { FeatureFlagKey } from '@/shared/contracts/feature-flags'

/** An account that is signed in, and the sign-in it uses. */
interface SignedIn {
  account: PublicUser
  accountSessionId: string
  /** Asks again, for a route that waits for something else in between. */
  isCurrent: () => boolean
}

/** The browser of the request. One that is signed out gets the redirect to the sign-in page. */
export const signedInBrowser = async (): Promise<SignedIn> => {
  const [account, identity] = await Promise.all([getCurrentUser(), getCurrentSessionIdentity()])
  return {
    account,
    accountSessionId: identity.sessionId,
    isCurrent: () => isCurrentAccountSession(account, identity)
  }
}

/** A sign-in by its id, for a page that sends no cookie. It does not count as activity of the account. */
export const signedInById = async (userId: string, accountSessionId: string): Promise<SignedIn | null> => {
  const account = await userService.getUserById(userId)
  if (!account || account.disabled || account.passwordChangeRequired || mfaSetupRequired(account)) return null
  return {
    account,
    accountSessionId,
    isCurrent: () => Boolean(findActiveAccountSessionById(accountSessionId, userId))
  }
}

interface OpenSessionRules {
  /** The account and the sign-in the session was made for, as far as its kind names them. */
  userId?: string
  accountSessionId?: string
  /** The kind of sessions that a change of the account ends. */
  revocation?: ViewerRevocationKind
  /** Left out where the service that asks checks its feature itself. */
  feature?: FeatureFlagKey
  allows: (account: PublicUser) => boolean
  /** Hears of an account without the right, such as for the audit log. */
  onDenied?: (account: PublicUser) => void
}

type OpenSessionAnswer =
  | { refusal: Response }
  | {
      refusal?: undefined
      account: PublicUser
      accountSessionId: string
      /** Whether nothing ended the sign-in since the answer. */
      isStillOpen: () => boolean
    }

/**
 * Whether an account may open, or keep open, something that streams past this app: a console, a remote desktop, a
 * container screen, a terminal or a device. The service that carries the stream asks when it opens and again while it
 * is open.
 *
 * That service takes a 5xx as no answer, which it bears for a while, and anything else but a 200 as a refusal, which
 * ends the stream for good. So a failed read is never a 403 here: one that throws becomes a 500, unreadable features
 * are a 503, and a signed-out browser gets the redirect to the sign-in page.
 */
export const checkOpenSession = async (
  signedIn: SignedIn | null,
  { userId, accountSessionId, revocation, feature, allows, onDenied }: OpenSessionRules
): Promise<OpenSessionAnswer> => {
  const refused = { refusal: internalStatus(403) }
  if (!signedIn) return refused
  const { account } = signedIn
  if (userId !== undefined && account.id !== userId) return refused
  if (accountSessionId !== undefined && signedIn.accountSessionId !== accountSessionId) return refused
  if (!allows(account)) {
    onDenied?.(account)
    return refused
  }
  const isStillOpen = () => !(revocation && hasPendingViewerRevocation(account.id, revocation)) && signedIn.isCurrent()
  if (!isStillOpen()) return refused

  if (feature) {
    const features = await loadFeatureFlags()
    if (!features) return { refusal: internalStatus(503) }
    if (!isFeatureEffective(features, feature)) return refused
  }
  return { account, accountSessionId: signedIn.accountSessionId, isStillOpen }
}
