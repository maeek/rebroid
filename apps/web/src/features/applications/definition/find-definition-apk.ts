import { getBff } from '@/lib/http/bff'
import type { ApkChoice } from '@/shared/contracts/apk-library'
import type { UploadedApk } from '@/shared/contracts/application'

/**
 * Finds the file's APK by hash among the APKs the user can choose, their own and shared ones, and
 * selects it through the same read as the `apk` search parameter. Any failure means "not found".
 */
export const findDefinitionApk = async (sha256: string): Promise<UploadedApk | null> => {
  try {
    const choices = await getBff<ApkChoice[]>('/api/bff/apks')
    const match = choices.find(choice => choice.sha256.toLowerCase() === sha256)
    if (!match) return null
    return await getBff<UploadedApk>(`/api/bff/apks?id=${encodeURIComponent(match.id)}`)
  } catch {
    return null
  }
}
