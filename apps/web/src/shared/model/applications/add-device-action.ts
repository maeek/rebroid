import { hasPermission, type PermissionMap } from '@/shared/permissions/permissions'

/** The one way to add a device this account may use: both kinds open the chooser, otherwise the allowed kind. */
export function addDeviceAction(canCreate: boolean, canEnroll: boolean) {
  if (canCreate && canEnroll) return { label: 'Add device', href: '/devices/new' }
  if (canCreate) return { label: 'Create virtual device', href: '/devices/new?kind=managed' }
  if (canEnroll) return { label: 'Connect existing device', href: '/devices/new?kind=external' }
  return null
}

/** Whether the account may create a managed device or enroll an external one now. */
export const resolveAddDeviceAccess = (permissions: PermissionMap, externalDevicesEnabled: boolean) => ({
  canCreate: hasPermission(permissions, 'applications:create'),
  canEnroll: hasPermission(permissions, 'devices:enroll-external') && externalDevicesEnabled
})
