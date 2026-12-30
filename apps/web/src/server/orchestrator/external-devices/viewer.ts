import { externalViewerGrants } from '@rebroid/core/contracts/external-devices'
import 'server-only'
import { isCurrentAccountSession } from '@/server/auth/account-sessions'
import { getCurrentSessionIdentity, getCurrentUser } from '@/server/auth/authorization'
import { forbiddenError } from '@/server/auth/permission-errors'
import { userService } from '@/server/auth/user'
import { assertViewerRevocationComplete } from '@/server/orchestrator/applications/viewer-grant-access'
import { requireFeature } from '@/server/orchestrator/features'
import { canUseExternalDevice } from '@/shared/permissions/external-devices'
import { hasPermission } from '@/shared/permissions/permissions'
import { viewerCapabilitiesFor, viewerCapabilitiesLost } from '@/shared/permissions/viewer-capabilities'
import { externalDeviceClient } from './client'
import type { ExternalViewerDisplay } from '@rebroid/core/android/android-device'

const forbidden = () => forbiddenError('You lack access to this device attachment.')

export async function loadExternalViewer(
  id: string,
  attachmentId: string,
  display: ExternalViewerDisplay = 'phone',
  desktopMode?: boolean
) {
  await requireFeature('feature.external-devices', 'api')
  const [account, identity] = await Promise.all([getCurrentUser('api'), getCurrentSessionIdentity()])
  if (!canUseExternalDevice(account) || !isCurrentAccountSession(account, identity)) throw forbidden()
  assertViewerRevocationComplete(account.id, 'external')
  const owner = { userId: account.id, administrator: account.isPlatformAdmin }
  const device = await externalDeviceClient.get(id, owner)
  if (device.ownerUserId !== account.id) throw forbidden()
  const capabilities = viewerCapabilitiesFor(account.effectivePermissions)
  const grants = externalViewerGrants.filter(grant => capabilities[grant])
  const session = await externalDeviceClient.viewer(id, { attachmentId, grants, display, desktopMode }, owner)
  const current = await userService.getUserById(account.id)
  if (
    !current ||
    current.passwordChangeRequired ||
    (device.transport === 'usb' && !current.isPlatformAdmin) ||
    !canUseExternalDevice(current) ||
    !isCurrentAccountSession(current, identity)
  )
    throw forbidden()
  if (viewerCapabilitiesLost(capabilities, viewerCapabilitiesFor(current.effectivePermissions))) throw forbidden()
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
  action: 'screenshot' | 'preview' | 'logcat' | 'desktopMode'
) {
  const [account, identity] = await Promise.all([getCurrentUser('api'), getCurrentSessionIdentity()])
  const showsScreen = action === 'screenshot' || action === 'preview'
  const permission = showsScreen ? 'applications:capture-screenshot' : 'applications:view-logs'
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
