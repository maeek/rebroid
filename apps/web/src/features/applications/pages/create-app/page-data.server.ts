import { orchestratorApkUploadsClient } from '@/server/orchestrator/applications/apk-client'
import { getRequiredServerOrchestratorUiSettings } from '@/server/orchestrator/get-server-ui-settings'
import { listPlatformImagesAction } from '@/server/orchestrator/platform/image-actions'

export const getCreateAppPageData = async (
  user: { isPlatformAdmin: boolean; ownerUserId: string },
  uploadedApkId?: string
) => {
  const [initialSettings, images, initialUploadedApk] = await Promise.all([
    getRequiredServerOrchestratorUiSettings(),
    user.isPlatformAdmin ? listPlatformImagesAction() : [],
    uploadedApkId ? orchestratorApkUploadsClient.findUploadedApk(uploadedApkId, user.ownerUserId) : null
  ])
  return { initialSettings, images, initialUploadedApk }
}
