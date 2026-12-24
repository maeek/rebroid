import { hasPermission, type PermissionMap } from './permissions'

export type ContainerWorkspaceAbilities = {
  view: boolean
  create: boolean
  /** Start, stop and delete. */
  operate: boolean
  open: boolean
  /** Send input and files to an open screen, and use its clipboard. */
  control: boolean
}

/**
 * What an account may do on container workspaces it can see. Viewing is the prerequisite of every other action, and
 * opening the screen that of controlling it. Platform administrators hold every ability.
 */
export const containerWorkspaceAbilities = (
  permissions: PermissionMap,
  isPlatformAdmin: boolean
): ContainerWorkspaceAbilities => {
  if (isPlatformAdmin) return { view: true, create: true, operate: true, open: true, control: true }
  const view = hasPermission(permissions, 'container-workspaces:view')
  const open = view && hasPermission(permissions, 'container-workspaces:open')
  return {
    view,
    create: view && hasPermission(permissions, 'container-workspaces:create'),
    operate: view && hasPermission(permissions, 'container-workspaces:operate'),
    open,
    control: open && hasPermission(permissions, 'container-workspaces:control')
  }
}
