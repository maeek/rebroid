import { machineConnectionAbilities } from './machine-connections'
import { remoteDesktopAbilities } from './remote-desktops'
import type { PermissionMap } from './permissions'

/** Whoever can open a remote desktop, their own or one linked to a virtual machine, can save sign-ins for them. */
export const mayUseSavedSignIns = (permissions: PermissionMap, isPlatformAdmin: boolean) =>
  remoteDesktopAbilities(permissions, isPlatformAdmin).view ||
  machineConnectionAbilities(permissions, isPlatformAdmin).use
