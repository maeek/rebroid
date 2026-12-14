import 'server-only'
import { isCurrentAccountSession } from '@/server/auth/account-sessions'
import { getCurrentSessionIdentity } from '@/server/auth/authorization'
import { userService } from '@/server/auth/user'
import { PublicActionError } from '@/server/errors/public-action-error'
import { hasPendingViewerRevocation } from '@/server/persistence/web-maintenance-repository'
import { revokeUserViewerSessions } from '@/server/users/revoke-viewer-sessions'
import { assertAutomationPermission } from '../automations/action-helpers'
import { orchestratorAutomationsClient } from '../automations/client'
import { requireFeature } from '../features'
import {
  requireApplicationPermissions,
  requireOwnedRuntimeContext,
  getAccessibleApplication,
  ownedRuntimeControlMessage,
  ownedRuntimeMessage
} from './actions/common/action-helpers'
import { sanitizeAndroidApplicationForUser, sanitizeScrcpySessionForUser } from './safety'
import { viewerCapabilitiesFor } from './viewer-capabilities'
import { orchestratorAppViewerClient } from './viewer-client'
import type { CurrentUserContext } from './actions/common/action-helpers'
import type { ViewerRevocationKind } from '@/server/persistence/web-maintenance-repository'
import type { ViewerStreamPrewarm } from '@/shared/contracts/application'

export const assertViewerRevocationComplete = (userId: string, kind?: ViewerRevocationKind) => {
  if (hasPendingViewerRevocation(userId, kind)) {
    throw new PublicActionError('Viewer access is being updated. Try again shortly.', {
      code: 'upstream_unavailable',
      status: 503
    })
  }
}

const staleViewerGrant = () =>
  new PublicActionError('Viewer authorization changed. Refresh and try again.', {
    code: 'forbidden',
    status: 403
  })

export const issueViewerGrant = async <Grant>(
  id: string,
  surface: 'main' | 'virtual',
  mint: (capabilities: ReturnType<typeof viewerCapabilitiesFor>) => Promise<Grant>
) => {
  const user = await requireOwnedRuntimeContext(
    id,
    surface === 'main' ? ownedRuntimeMessage : ownedRuntimeControlMessage,
    surface === 'virtual'
      ? requireApplicationPermissions(
          'You do not have permission to add displays for this viewer.',
          'applications:control-viewer'
        )
      : undefined
  )
  return mintViewerGrant(user, surface, mint)
}

export const loadViewerPageApplication = async (id: string) => {
  const { app, user } = await getAccessibleApplication(id)
  return {
    app: sanitizeAndroidApplicationForUser(app, user),
    isForeignOwnedApp: app.ownerUserId !== user.ownerUserId,
    openSession: async (shortcutRunId?: string, prewarm?: ViewerStreamPrewarm) => {
      if (app.ownerUserId !== user.ownerUserId) {
        throw new PublicActionError(ownedRuntimeMessage, { code: 'forbidden', status: 403 })
      }
      if (shortcutRunId !== undefined) {
        assertAutomationPermission(user, 'automations:run')
        await orchestratorAutomationsClient.assertShortcutViewerTarget(user.ownerUserId, shortcutRunId, id)
      }
      const current = await mintViewerGrant(user, 'main', access =>
        orchestratorAppViewerClient.getScrcpySession(id, access, prewarm)
      )
      if (shortcutRunId !== undefined) {
        assertAutomationPermission(current.user, 'automations:run')
        await orchestratorAutomationsClient.assertShortcutViewerTarget(user.ownerUserId, shortcutRunId, id)
      }
      return sanitizeScrcpySessionForUser(current.grant, current.user)
    }
  }
}

const mintViewerGrant = async <Grant>(
  user: CurrentUserContext,
  surface: 'main' | 'virtual',
  mint: (capabilities: ReturnType<typeof viewerCapabilitiesFor>) => Promise<Grant>
) => {
  const identity = await getCurrentSessionIdentity()
  if (identity.userId !== user.ownerUserId) throw staleViewerGrant()

  const capabilities = viewerCapabilitiesFor(user.permissions)
  if (surface === 'virtual') await requireFeature('feature.display-virtual')

  assertViewerRevocationComplete(user.ownerUserId)
  const grant = await mint(capabilities)
  const account = await userService.getUserById(user.ownerUserId)
  if (
    !account ||
    account.disabled ||
    account.passwordChangeRequired ||
    account.isPlatformAdmin !== user.isPlatformAdmin
  ) {
    await revokeUserViewerSessions(user.ownerUserId)
    throw staleViewerGrant()
  }

  const current = viewerCapabilitiesFor(account.effectivePermissions)
  if (
    (capabilities.control && !current.control) ||
    (capabilities.clipboard && !current.clipboard) ||
    (capabilities.screenshot && !current.screenshot)
  ) {
    await revokeUserViewerSessions(user.ownerUserId)
    throw staleViewerGrant()
  }

  // The sidecar may return a reused grant. Withhold it if this request's session was invalidated.
  if (!isCurrentAccountSession(account, identity)) throw staleViewerGrant()
  assertViewerRevocationComplete(user.ownerUserId)
  return {
    grant,
    user: { ...user, permissions: account.effectivePermissions, quotas: account.effectiveQuotas }
  }
}
