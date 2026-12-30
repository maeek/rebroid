import { changedPermissions, decisionOf } from '@/shared/permissions/access-levels'
import type { PermissionMap } from '@/shared/permissions/permissions'

/** Which permissions of a group a change granted, denied or unset. Undefined when it changed none. */
export const permissionChanges = (before: PermissionMap, after: PermissionMap) => {
  const changed = changedPermissions(before, after)
  if (changed.length === 0) return undefined
  const now = (decision: ReturnType<typeof decisionOf>) => changed.filter(id => decisionOf(after, id) === decision)
  return { granted: now('allow'), denied: now('deny'), unset: now('unset') }
}
