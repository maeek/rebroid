import { hasPermission, type PermissionMap } from './permissions'

/** The APK library is for people who can create devices or replace a device's APK. */
export const canBrowseApks = (permissions: PermissionMap) =>
  hasPermission(permissions, 'applications:create') || hasPermission(permissions, 'applications:update-apk')

/** Administrators read every application; everyone else reads only their own. */
export const canReadApplication = (
  user: { isPlatformAdmin: boolean; ownerUserId: string },
  ownerUserId: string | null | undefined
) => user.isPlatformAdmin || ownerUserId === user.ownerUserId

/** Logs are for the owner; backend details are for anyone holding the permission. */
export const resolveAppDiagnosticsAccess = (permissions: PermissionMap, isForeignOwnedApp: boolean) => {
  const canViewLogs = !isForeignOwnedApp && hasPermission(permissions, 'applications:view-logs')
  const canViewDetails = hasPermission(permissions, 'applications:view-backend-details')
  return { canViewLogs, canViewDetails, canDiagnose: canViewLogs || canViewDetails }
}
