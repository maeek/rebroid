import { hasPermission, type PermissionMap } from './permissions'

export type VmConsoleCapabilities = { control: boolean; clipboard: boolean }

export const canOpenVmConsole = (permissions: PermissionMap) =>
  hasPermission(permissions, 'virtual-machines:open-console')

/** What an account may do in a virtual machine console it opens; nothing without the permission to open one. */
export const vmConsoleCapabilitiesFor = (permissions: PermissionMap): VmConsoleCapabilities => {
  const open = canOpenVmConsole(permissions)
  return {
    control: open && hasPermission(permissions, 'virtual-machines:control-console'),
    clipboard: open && hasPermission(permissions, 'virtual-machines:sync-console-clipboard')
  }
}
