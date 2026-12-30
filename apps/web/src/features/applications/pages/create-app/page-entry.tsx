import { getTranslations } from 'next-intl/server'
import { CreateAppPage } from '@/features/applications/create/create-app-page'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { OrchestratorPageBoundary } from '@/server/orchestrator/orchestrator-page-boundary'
import { PlatformRouteUnavailable } from '@/shared/ui/page/platform-route-unavailable'
import { getCreateAppPageData } from './page-data.server'

export const CreateAppPageEntry = async ({
  initialImage,
  uploadedApkId,
  importKey
}: { initialImage?: string; uploadedApkId?: string; importKey?: string } = {}) => {
  const user = await getCurrentUserContext()
  const t = await getTranslations('applications')

  return (
    <OrchestratorPageBoundary
      load={() => getCreateAppPageData(user, uploadedApkId)}
      fallback={requestId => (
        <PlatformRouteUnavailable
          page='/machines/new/android'
          requestId={requestId}
          description={t('createAppPage.description')}
        />
      )}
    >
      {({ images, initialSettings, initialUploadedApk, defaultImagePlayServices }) => (
        <CreateAppPage
          images={images}
          defaultImagePlayServices={defaultImagePlayServices}
          initialContainerImage={initialImage}
          initialSettings={initialSettings}
          permissions={user.permissions}
          canBuildImages={user.isPlatformAdmin}
          canManageGateways={user.isPlatformAdmin}
          initialUploadedApk={initialUploadedApk}
          apkSelectionUnavailable={Boolean(uploadedApkId && !initialUploadedApk)}
          importKey={importKey}
        />
      )}
    </OrchestratorPageBoundary>
  )
}
