import { PublicActionError } from '@/server/errors/public-action-error'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { hasPermission } from '@/shared/permissions/permissions'

/** The signed-in APK uploader. Session failures throw 401; other failures keep their own status. */
export const requireApkUploader = async () => {
  const user = await getCurrentUserContext('api')
  if (!hasPermission(user.permissions, 'applications:upload-apk')) {
    throw new PublicActionError('APK upload permission is required.', { code: 'forbidden', status: 403 })
  }
  return user
}
