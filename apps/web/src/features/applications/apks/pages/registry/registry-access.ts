import { canBrowseApks } from '@/shared/permissions/applications'
import { hasPermission, type PermissionMap } from '@/shared/permissions/permissions'
import type { RegistryView } from './registry-views'

export type RegistryAccess = { library: boolean; review: boolean }

export const registryAccess = (permissions: PermissionMap, isPlatformAdmin: boolean): RegistryAccess => ({
  library: canBrowseApks(permissions) || isPlatformAdmin,
  review: hasPermission(permissions, 'apks:review')
})

/** The section to show: review only when asked for and allowed, or when it is the only one allowed. */
export const resolveRegistryView = (access: RegistryAccess, requested: string | string[] | undefined) => {
  if (access.review && (requested === 'review' || !access.library)) return 'review' satisfies RegistryView
  return access.library ? ('library' satisfies RegistryView) : null
}
