import { orchestratorApkUploadsClient } from '@/server/orchestrator/applications/apk-client'
import { orchestratorAppCatalogClient } from '@/server/orchestrator/applications/catalog-client'
import { getRequiredServerOrchestratorUiSettings } from '@/server/orchestrator/get-server-ui-settings'
import { listPlatformImagesAction } from '@/server/orchestrator/platform/image-actions'

export const getCreateAppPageData = async (
  user: { isPlatformAdmin: boolean; ownerUserId: string },
  uploadedApkId?: string
) => {
  const [initialSettings, images, initialUploadedApk, defaultImagePlayServices] = await Promise.all([
    getRequiredServerOrchestratorUiSettings(),
    user.isPlatformAdmin ? listPlatformImagesAction() : [],
    uploadedApkId ? orchestratorApkUploadsClient.findUploadedApk(uploadedApkId, user.ownerUserId) : null,
    orchestratorAppCatalogClient.defaultImagePlayServices().catch(() => null)
  ])
  return { initialSettings, images, initialUploadedApk, defaultImagePlayServices }
}
