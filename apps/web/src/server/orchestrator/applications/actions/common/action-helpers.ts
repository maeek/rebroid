import { PublicActionError } from '@/server/errors/public-action-error'
import { hasPermission, type PermissionId } from '@/shared/permissions/permissions'
import { getCurrentUserContext } from '../../../current-user'
import { orchestratorAppCatalogClient } from '../../catalog-client'
import { sanitizeAndroidApplicationForUser } from '../../safety'

export type CurrentUserContext = Awaited<ReturnType<typeof getCurrentUserContext>>

type ApplicationAccess = {
  authorize?: (user: CurrentUserContext) => void
  response?: 'api'
}

export const requireApplicationPermissions = (
  message: string,
  ...permissions: [PermissionId, ...PermissionId[]]
): ApplicationAccess => ({
  authorize(user) {
    if (!permissions.every(permission => hasPermission(user.permissions, permission))) {
      throw new PublicActionError(message, { code: 'forbidden', status: 403 })
    }
  }
})

const readApplicationActor = async ({ authorize, response }: ApplicationAccess) => {
  const user = await getCurrentUserContext(response)
  authorize?.(user)
  return user
}

export const getAccessibleApplication = async (id: string, access: ApplicationAccess = {}) => {
  const user = await readApplicationActor(access)
  const app = await orchestratorAppCatalogClient.getApplication(id)
  if (!user.isPlatformAdmin && app.ownerUserId !== user.ownerUserId) {
    throw new PublicActionError('Application not found.', { code: 'not_found', status: 404 })
  }
  return { app, user }
}

export const getSanitizedAccessibleApplication = async (id: string, response?: 'api') => {
  const { app, user } = await getAccessibleApplication(id, { response })
  return sanitizeAndroidApplicationForUser(app, user)
}

export const assertCanUseOwnedApplicationRuntime = async (
  id: string,
  message: string,
  access: ApplicationAccess = {}
) => {
  const user = await readApplicationActor(access)
  const app = await orchestratorAppCatalogClient.getApplication(id)
  if (app.ownerUserId !== user.ownerUserId) {
    throw new PublicActionError(message, { code: 'forbidden', status: 403 })
  }
  return { app, user }
}

export const requireOwnedRuntimeContext = async (id: string, message: string, access: ApplicationAccess = {}) => {
  const user = await readApplicationActor(access)
  const target = await orchestratorAppCatalogClient.getViewerRuntime(id)
  if (target.ownerUserId !== user.ownerUserId) {
    throw new PublicActionError(message, { code: 'forbidden', status: 403 })
  }
  return user
}

export const ownedRuntimeMessage = 'Open this app as your own copy before using its live session.'

export const ownedRuntimeControlMessage =
  'Open this app as your own copy before starting or controlling its live session.'
