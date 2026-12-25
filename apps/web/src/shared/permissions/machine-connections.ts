import { remoteDesktopAbilities } from './remote-desktops'
import { virtualMachineAbilities } from './virtual-machines'
import type { PermissionMap } from './permissions'

/** What an account may do with the remote desktops linked to a virtual machine it can see. */
export type MachineConnectionAbilities = {
  /** See them and open them. It takes what RDP of the machine takes, because their input cannot be filtered. */
  use: boolean
  /** Add, change and delete them. */
  manage: boolean
  /** Enter an address, which Rebroid's own server then connects to. */
  typeAddress: boolean
}

export const machineConnectionAbilities = (
  permissions: PermissionMap,
  isPlatformAdmin: boolean
): MachineConnectionAbilities => {
  const { openConsole, configureConsole, console } = virtualMachineAbilities(permissions, isPlatformAdmin)
  const use = openConsole && console.control && console.clipboard
  const manage = use && configureConsole
  return { use, manage, typeAddress: manage && remoteDesktopAbilities(permissions, isPlatformAdmin).create }
}
