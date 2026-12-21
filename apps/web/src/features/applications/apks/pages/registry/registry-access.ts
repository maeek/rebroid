import { canBrowseApks } from '@/shared/permissions/applications'
import { hasPermission, type PermissionMap } from '@/shared/permissions/permissions'
import { virtualMachineAbilities } from '@/shared/permissions/virtual-machines'
import type { RegistryView } from './registry-views'

export type RegistryAccess = { library: boolean; review: boolean; templates: boolean }

export const registryAccess = (
  permissions: PermissionMap,
  isPlatformAdmin: boolean,
  virtualMachinesEnabled = false
): RegistryAccess => ({
  library: canBrowseApks(permissions) || isPlatformAdmin,
  review: hasPermission(permissions, 'apks:review'),
  templates: virtualMachinesEnabled && virtualMachineAbilities(permissions, isPlatformAdmin).create
})

/** The sections the account may open, in the order the switcher shows them. */
export const registryViews = (access: RegistryAccess): RegistryView[] =>
  (['library', 'review', 'templates'] as const).filter(view => access[view])

/** The section to show: the one asked for when allowed, else the first one allowed. */
export const resolveRegistryView = (access: RegistryAccess, requested: string | string[] | undefined) => {
  const allowed = registryViews(access)
  return allowed.find(view => view === requested) ?? allowed[0] ?? null
}
