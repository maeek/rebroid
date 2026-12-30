import { viewerAuthorizationHeaders } from '@rebroid/core/access/headers'
import { z } from 'zod'
import { hasExternalViewerSecret, hasInternalSecret } from '@/server/auth/internal-secret'
import { checkOpenSession, signedInBrowser } from '@/server/auth/open-session'
import { internalOwnerUserId, internalRouteHeaders, internalStatus } from '@/server/http/internal-route'
import { orchestratorAppCatalogClient } from '@/server/orchestrator/applications/catalog-client'
import { externalDeviceClient } from '@/server/orchestrator/external-devices/client'
import { OrchestratorRequestError } from '@/server/orchestrator/request'
import { runtimeIdPattern } from '@/shared/model/input-limits'
import { canUseExternalDevice } from '@/shared/permissions/external-devices'
import { viewerCapabilitiesFor } from '@/shared/permissions/viewer-capabilities'

const targetSchema = z.object({
  appId: z.uuid(),
  runtimeId: z.union([z.string().regex(runtimeIdPattern), z.uuid()]),
  ownerUserId: internalOwnerUserId
})

/** Whether the orchestrator said that the device is gone or not the account's, and not that it is busy or away. */
const refusesDevice = (error: unknown) =>
  error instanceof OrchestratorRequestError && error.status < 500 && error.status !== 429

/**
 * The display service asks, for a browser opening a device's screen and again while it is open, whether the browser's
 * account may see that device.
 */
export const GET = async (request: Request) => {
  const kind = request.headers.get(viewerAuthorizationHeaders.kind)
  const external = kind === 'external'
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
  const { appId, runtimeId, ownerUserId } = target.data
  const session = await checkOpenSession(await signedInBrowser(), {
    userId: ownerUserId,
    revocation: external ? 'external' : 'managed',
    allows: account => !external || canUseExternalDevice(account)
  })
  if (session.refusal) return session.refusal
  const { account, accountSessionId } = session
  const owner = { userId: account.id, administrator: account.isPlatformAdmin }
  let device: { deviceId: string; ownerUserId: string | null; runtimeId: string | null }
  try {
    device = external
      ? await externalDeviceClient
          .attachment(appId, runtimeId, owner, request.signal)
          .then(value => ({ ...value, runtimeId: value.attachmentId }))
      : await orchestratorAppCatalogClient.getViewerRuntime(appId, request.signal)
  } catch (error) {
    // Without an answer about the device, the viewer must not take this for a refusal.
    return internalStatus(refusesDevice(error) ? 403 : 503)
  }
  if (
    device.deviceId !== appId ||
    device.ownerUserId !== account.id ||
    device.runtimeId !== runtimeId ||
    !session.isStillOpen()
  ) {
    return internalStatus(403)
  }
  return Response.json(
    {
      ownerUserId: account.id,
      accountSessionId,
      capabilities: viewerCapabilitiesFor(account.effectivePermissions)
    },
    { headers: internalRouteHeaders }
  )
}
