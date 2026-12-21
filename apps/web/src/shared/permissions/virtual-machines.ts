import { hasPermission, type PermissionMap } from './permissions'
import { vmConsoleCapabilitiesFor, type VmConsoleCapabilities } from './vm-console'

export type VirtualMachineAbilities = {
  view: boolean
  start: boolean
  stop: boolean
  restart: boolean
  changeAutostart: boolean
  editDetails: boolean
  configureConsole: boolean
  viewBackendDetails: boolean
  manageSnapshots: boolean
  create: boolean
  delete: boolean
  openConsole: boolean
  console: VmConsoleCapabilities
}

/**
 * What an account may do on virtual machines it can see. Viewing is the prerequisite of every other action.
 * Platform administrators hold every ability, including full console control.
 */
export const virtualMachineAbilities = (
  permissions: PermissionMap,
  isPlatformAdmin: boolean
): VirtualMachineAbilities => {
  if (isPlatformAdmin) {
    return {
      view: true,
      start: true,
      stop: true,
      restart: true,
      changeAutostart: true,
      editDetails: true,
      configureConsole: true,
      viewBackendDetails: true,
      manageSnapshots: true,
      create: true,
      delete: true,
      openConsole: true,
      console: { control: true, clipboard: true }
    }
  }
  const view = hasPermission(permissions, 'virtual-machines:view')
  const allowed = (id: Parameters<typeof hasPermission>[1]) => view && hasPermission(permissions, id)
  const console = view ? vmConsoleCapabilitiesFor(permissions) : { control: false, clipboard: false }
  return {
    view,
    start: allowed('virtual-machines:start'),
    stop: allowed('virtual-machines:stop'),
    restart: allowed('virtual-machines:restart'),
    changeAutostart: allowed('virtual-machines:change-autostart'),
    editDetails: allowed('virtual-machines:edit-details'),
    configureConsole: allowed('virtual-machines:configure-console'),
    viewBackendDetails: allowed('virtual-machines:view-backend-details'),
    manageSnapshots: allowed('virtual-machines:manage-snapshots'),
    create: allowed('virtual-machines:create'),
    delete: allowed('virtual-machines:delete'),
    openConsole: allowed('virtual-machines:open-console'),
    console
  }
}
