import { availableMachineKinds, newMachineDestination } from '@/shared/model/machines/machine-kinds'
import { hasPermission, type PermissionMap } from '@/shared/permissions/permissions'

/**
 * The one way to add a machine this account may use: the New chooser when several kinds are open, otherwise the one
 * kind. The caller words the button, so the link carries no label.
 */
export function addDeviceAction(canCreate: boolean, canEnroll: boolean) {
  const href = newMachineDestination(availableMachineKinds({ android: canCreate, external: canEnroll }))
  return href ? { href } : null
}

/** Whether the account may create a managed device or enroll an external one now. */
export const resolveAddDeviceAccess = (permissions: PermissionMap, externalDevicesEnabled: boolean) => ({
  canCreate: hasPermission(permissions, 'applications:create'),
  canEnroll: hasPermission(permissions, 'devices:enroll-external') && externalDevicesEnabled
})
