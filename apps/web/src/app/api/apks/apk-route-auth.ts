import { assertPermission } from '@/server/auth/permission-errors'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'

/** The signed-in APK uploader. Session failures throw 401; other failures keep their own status. */
export const requireApkUploader = async () => {
  const user = await getCurrentUserContext('api')
  assertPermission(user.permissions, 'applications:upload-apk', 'APK upload permission is required.')
  return user
}
