import 'server-only'
import { isCurrentAccountSession } from '@/server/auth/account-sessions'
import { getCurrentSessionIdentity, getCurrentUser } from '@/server/auth/authorization'
import { userService } from '@/server/auth/user'
import { PublicActionError } from '@/server/errors/public-action-error'
import { viewerCapabilitiesFor } from '@/server/orchestrator/applications/viewer-capabilities'
import { assertViewerRevocationComplete } from '@/server/orchestrator/applications/viewer-grant-access'
import { requireFeature } from '@/server/orchestrator/features'
import { hasPermission, type PermissionMap } from '@/shared/permissions/permissions'
import { externalDeviceClient } from './client'
import type { ExternalViewerDisplay } from '@rebroid/core/android/android-device'

const forbidden = () =>
  new PublicActionError('You lack access to this device attachment.', {
    code: 'forbidden',
    status: 403
  })

const canUseExternalDevice = (account: { isPlatformAdmin: boolean; effectivePermissions: PermissionMap }) =>
  account.isPlatformAdmin || hasPermission(account.effectivePermissions, 'devices:use-external')

export async function loadExternalViewer(id: string, attachmentId: string, display: ExternalViewerDisplay = 'phone') {
  await requireFeature('feature.external-devices', 'api')
  const [account, identity] = await Promise.all([getCurrentUser('api'), getCurrentSessionIdentity()])
  if (!canUseExternalDevice(account) || !isCurrentAccountSession(account, identity)) throw forbidden()
  assertViewerRevocationComplete(account.id, 'external')
  const owner = { userId: account.id, administrator: account.isPlatformAdmin }
  const device = await externalDeviceClient.get(id, owner)
  if (device.ownerUserId !== account.id) throw forbidden()
  const capabilities = viewerCapabilitiesFor(account.effectivePermissions)
  const grants = Object.entries(capabilities)
    .filter(([, allowed]) => allowed)
    .map(([grant]) => grant)
  const session = await externalDeviceClient.viewer(id, attachmentId, owner, grants, display)
  const current = await userService.getUserById(account.id)
  if (
    !current ||
    current.passwordChangeRequired ||
    (device.transport === 'usb' && !current.isPlatformAdmin) ||
    !canUseExternalDevice(current) ||
    !isCurrentAccountSession(current, identity)
  )
    throw forbidden()
  const currentCapabilities = viewerCapabilitiesFor(current.effectivePermissions)
  if (
    (capabilities.control && !currentCapabilities.control) ||
    (capabilities.clipboard && !currentCapabilities.clipboard) ||
    (capabilities.screenshot && !currentCapabilities.screenshot)
  )
    throw forbidden()
  assertViewerRevocationComplete(account.id, 'external')
  return {
    session,
    canControl: capabilities.control,
    canClipboard: capabilities.clipboard,
    canScreenshot: capabilities.screenshot
  }
}

export async function runExternalViewerTool(
  id: string,
  attachmentId: string,
  action: 'screenshot' | 'logcat' | 'desktopMode'
) {
  const [account, identity] = await Promise.all([getCurrentUser('api'), getCurrentSessionIdentity()])
  const permission = action === 'screenshot' ? 'applications:capture-screenshot' : 'applications:view-logs'
  const assertAccess = (current: typeof account | null) => {
    if (
      !current ||
      current.passwordChangeRequired ||
      !canUseExternalDevice(current) ||
      !hasPermission(current.effectivePermissions, permission) ||
      !isCurrentAccountSession(current, identity)
    )
      throw forbidden()
    assertViewerRevocationComplete(current.id, 'external')
  }
  assertAccess(account)
  const result = await externalDeviceClient[action](id, attachmentId, {
    userId: account.id,
    administrator: account.isPlatformAdmin
  })
  const current = await userService.getUserById(account.id)
  assertAccess(current)
  if (current?.isPlatformAdmin !== account.isPlatformAdmin) throw forbidden()
  return result
}
