import { hasPermission, type PermissionMap } from '@/shared/permissions/permissions'

/**
 * The one way to add a device this account may use: both kinds open the chooser, otherwise the allowed kind. The
 * caller words the button, so the link carries no label.
 */
export function addDeviceAction(canCreate: boolean, canEnroll: boolean) {
  if (canCreate && canEnroll) return { href: '/machines/new/android' }
  if (canCreate) return { href: '/machines/new/android?kind=managed' }
  if (canEnroll) return { href: '/machines/new/android?kind=external' }
  return null
}

/** Whether the account may create a managed device or enroll an external one now. */
export const resolveAddDeviceAccess = (permissions: PermissionMap, externalDevicesEnabled: boolean) => ({
  canCreate: hasPermission(permissions, 'applications:create'),
  canEnroll: hasPermission(permissions, 'devices:enroll-external') && externalDevicesEnabled
})
