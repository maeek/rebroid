import { getBff } from '@/lib/http/bff'
import type { UploadedApk } from '@/shared/contracts/application'

/**
 * Finds the file's APK by hash among the APKs the user can choose, their own and shared ones, and selects it
 * through the same read as the `apk` search parameter. Any failure means "not found".
 */
export const findDefinitionApk = async (sha256: string): Promise<UploadedApk | null> => {
  try {
    return await getBff<UploadedApk | null>(`/api/bff/apks?${new URLSearchParams({ sha256 })}`)
  } catch {
    return null
  }
}
