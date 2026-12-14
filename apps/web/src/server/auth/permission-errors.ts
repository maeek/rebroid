import 'server-only'
import { PublicActionError } from '@/server/errors/public-action-error'
import { hasPermission, type PermissionId, type PermissionMap } from '@/shared/permissions/permissions'

/** The 403 error every permission check throws. */
export const forbiddenError = (message: string) => new PublicActionError(message, { code: 'forbidden', status: 403 })

export function assertPermission(permissions: PermissionMap, permission: PermissionId, message: string): void {
  if (!hasPermission(permissions, permission)) throw forbiddenError(message)
}

export function assertPlatformAdmin(actor: { isPlatformAdmin: boolean }): void {
  if (!actor.isPlatformAdmin) throw forbiddenError('Administrator access is required.')
}
