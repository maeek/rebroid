import { orchestratorApkUploadsClient } from '@/server/orchestrator/applications/apk-client'
import { orchestratorAppCatalogClient } from '@/server/orchestrator/applications/catalog-client'
import { getRequiredServerOrchestratorUiSettings } from '@/server/orchestrator/get-server-ui-settings'
import { readOrchestratorPage } from '@/server/orchestrator/orchestrator-page-read'
import { listPlatformImagesAction } from '@/server/orchestrator/platform/image-actions'
import { streamed } from '@/server/streamed'

export const getCreateAppPageData = async (
  user: { isPlatformAdmin: boolean; ownerUserId: string },
  uploadedApkId?: string
) => {
  const [initialSettings, initialUploadedApk, images, defaultImagePlayServices] = await Promise.all([
    getRequiredServerOrchestratorUiSettings(),
    uploadedApkId ? orchestratorApkUploadsClient.findUploadedApk(uploadedApkId, user.ownerUserId) : null,
    // The container engine answers these two, so the form does not wait for them.
    streamed(readOrchestratorPage(async () => (user.isPlatformAdmin ? listPlatformImagesAction() : []))),
    streamed(orchestratorAppCatalogClient.defaultImagePlayServices().catch(() => null))
  ])
  return { initialSettings, images, initialUploadedApk, defaultImagePlayServices }
}
