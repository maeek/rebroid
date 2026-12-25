import { hasPermission, type PermissionMap } from './permissions'

export type RemoteDesktopAbilities = {
  view: boolean
  /** Add, change and delete. */
  create: boolean
  open: boolean
}

/**
 * What an account may do with the remote desktops it can see. Viewing is the prerequisite of the others. Platform
 * administrators hold every ability.
 */
export const remoteDesktopAbilities = (
  permissions: PermissionMap,
  isPlatformAdmin: boolean
): RemoteDesktopAbilities => {
  if (isPlatformAdmin) return { view: true, create: true, open: true }
  const view = hasPermission(permissions, 'remote-desktops:view')
  return {
    view,
    create: view && hasPermission(permissions, 'remote-desktops:create'),
    open: view && hasPermission(permissions, 'remote-desktops:open')
  }
}
