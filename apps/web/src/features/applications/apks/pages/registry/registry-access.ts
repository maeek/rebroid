import { canBrowseApks } from '@/shared/permissions/applications'
import { hasPermission, type PermissionMap } from '@/shared/permissions/permissions'
import { virtualMachineAbilities } from '@/shared/permissions/virtual-machines'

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

/** The list of APKs the account sees: reviewers get every APK with its review actions, others the ones they may use. */
export const registryApkList = (access: RegistryAccess): 'review' | 'library' | null => {
  if (access.review) return 'review'
  return access.library ? 'library' : null
}

export const hasRegistryAccess = (access: RegistryAccess) => access.library || access.review || access.templates
