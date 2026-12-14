import { viewerAuthorizationHeaders } from '@rebroid/core/access/headers'
import { z } from 'zod'
import { isCurrentAccountSession } from '@/server/auth/account-sessions'
import { getCurrentSessionIdentity, getCurrentUser } from '@/server/auth/authorization'
import { hasExternalViewerSecret, hasInternalSecret } from '@/server/auth/internal-secret'
import { internalOwnerUserId, internalRouteHeaders, internalStatus } from '@/server/http/internal-route'
import { orchestratorAppCatalogClient } from '@/server/orchestrator/applications/catalog-client'
import { externalDeviceClient } from '@/server/orchestrator/external-devices/client'
import { hasPendingViewerRevocation } from '@/server/persistence/web-maintenance-repository'
import { runtimeIdPattern } from '@/shared/model/input-limits'
import { canUseExternalDevice } from '@/shared/permissions/external-devices'
import { viewerCapabilitiesFor } from '@/shared/permissions/viewer-capabilities'

const targetSchema = z.object({
  appId: z.uuid(),
  runtimeId: z.union([z.string().regex(runtimeIdPattern), z.uuid()]),
  ownerUserId: internalOwnerUserId
})

export const GET = async (request: Request) => {
  const kind = request.headers.get(viewerAuthorizationHeaders.kind)
  const external = kind === 'external'
  const viewerKind = external ? 'external' : 'managed'
  if (!(external ? hasExternalViewerSecret : hasInternalSecret)(request.headers) || (kind !== null && !external)) {
    return internalStatus(401)
  }

  const target = targetSchema.safeParse({
    appId: request.headers.get(viewerAuthorizationHeaders.app),
    runtimeId: request.headers.get(viewerAuthorizationHeaders.runtime),
    ownerUserId: request.headers.get(viewerAuthorizationHeaders.owner)
  })
  if (!target.success || z.uuid().safeParse(target.data.runtimeId).success !== external) {
    return internalStatus(403)
  }
  const authorized = await Promise.all([getCurrentUser(), getCurrentSessionIdentity()]).catch(() => null)
  if (!authorized) return internalStatus(403)
  const [account, identity] = authorized
  if (account.id !== target.data.ownerUserId || hasPendingViewerRevocation(account.id, viewerKind)) {
    return internalStatus(403)
  }

  if (external && !canUseExternalDevice(account)) {
    return internalStatus(403)
  }
  const device = await (
    external
      ? externalDeviceClient
          .attachment(
            target.data.appId,
            target.data.runtimeId,
            {
              userId: account.id,
              administrator: account.isPlatformAdmin
            },
            request.signal
          )
          .then(value => ({ ...value, runtimeId: value.attachmentId }))
      : orchestratorAppCatalogClient.getViewerRuntime(target.data.appId, request.signal)
  ).catch(() => null)
  if (
    !device ||
    device.deviceId !== target.data.appId ||
    device.ownerUserId !== account.id ||
    device.runtimeId !== target.data.runtimeId ||
    hasPendingViewerRevocation(account.id, viewerKind) ||
    !isCurrentAccountSession(account, identity)
  ) {
    return internalStatus(403)
  }
  return Response.json(
    {
      ownerUserId: account.id,
      accountSessionId: identity.sessionId,
      capabilities: viewerCapabilitiesFor(account.effectivePermissions)
    },
    { headers: internalRouteHeaders }
  )
}
