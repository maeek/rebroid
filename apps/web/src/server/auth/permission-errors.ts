import 'server-only'
import { PublicActionError } from '@/server/errors/public-action-error'
import { hasPermission, type PermissionId, type PermissionMap } from '@/shared/permissions/permissions'
import type { MessageKey } from '@/i18n/message-key'

/** The 403 error every permission check throws. `messageKey` names the client's translation of `message`. */
export const forbiddenError = (message: string, messageKey?: MessageKey) =>
  new PublicActionError(message, { code: 'forbidden', status: 403, ...(messageKey && { messageKey }) })

export function assertPermission(permissions: PermissionMap, permission: PermissionId, message: string): void {
  if (!hasPermission(permissions, permission)) throw forbiddenError(message)
}

export function assertPlatformAdmin(actor: { isPlatformAdmin: boolean }): void {
  if (!actor.isPlatformAdmin) throw forbiddenError('Administrator access is required.', 'errors.auth.adminRequired')
}
