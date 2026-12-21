import { availableMachineKinds, newMachineDestination } from '@/shared/model/machines/machine-kinds'
import { hasPermission, type PermissionMap } from '@/shared/permissions/permissions'

/**
 * The one way to add a machine this account may use: the New chooser when several kinds are open, otherwise the one
 * kind. The caller words the button, so the link carries no label.
 */
export function addDeviceAction(canCreate: boolean, canEnroll: boolean, canCreateVirtualMachines = false) {
  const href = newMachineDestination(
    availableMachineKinds({ android: canCreate, external: canEnroll, 'virtual-machine': canCreateVirtualMachines })
  )
  return href ? { href } : null
}

/**
 * Whether the account may create a managed device or enroll an external one now. External devices need Android, so
 * their flag is only effective while Android is.
 */
export const resolveAddDeviceAccess = (
  permissions: PermissionMap,
  externalDevicesEnabled: boolean,
  androidEnabled = true
) => ({
  canCreate: androidEnabled && hasPermission(permissions, 'applications:create'),
  canEnroll: hasPermission(permissions, 'devices:enroll-external') && externalDevicesEnabled
})

/** Whether the account may create virtual machines: administrators from scratch, others from templates. */
export const canCreateVirtualMachines = (
  permissions: PermissionMap,
  isPlatformAdmin: boolean,
  virtualMachinesEnabled: boolean
) =>
  virtualMachinesEnabled &&
  (isPlatformAdmin ||
    (hasPermission(permissions, 'virtual-machines:view') && hasPermission(permissions, 'virtual-machines:create')))
