import { hasPermission, type PermissionMap } from './permissions'

/** The account may connect to or enroll external devices, so it may see the ones it registered. */
export const canAccessExternalDevices = (permissions: PermissionMap) =>
  hasPermission(permissions, 'devices:use-external') || hasPermission(permissions, 'devices:enroll-external')

/** Administrators and accounts allowed to use external devices may open one. */
export const canUseExternalDevice = (account: { isPlatformAdmin: boolean; effectivePermissions: PermissionMap }) =>
  account.isPlatformAdmin || hasPermission(account.effectivePermissions, 'devices:use-external')

/** A run or shortcut may target an owned external device; USB devices also need an administrator. */
export const canTargetExternalDevice = (
  user: { isPlatformAdmin: boolean; ownerUserId: string },
  device: { ownerUserId: string; transport: string }
) => device.ownerUserId === user.ownerUserId && (device.transport !== 'usb' || user.isPlatformAdmin)
