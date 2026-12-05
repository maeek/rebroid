import { inventoryLabels } from '@/shared/model/applications/inventory-labels'
import { redirect } from 'next/navigation'
import { CreateAppForm } from '@/features/applications/create/create-app-form'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { OrchestratorPageBoundary } from '@/server/orchestrator/orchestrator-page-boundary'
import { hasPermission } from '@/shared/permissions/permissions'
import { EditorPage } from '@/shared/ui/page/editor-page'
import { PlatformRouteUnavailable } from '@/shared/ui/page/platform-route-unavailable'
import { getCreateAppPageData } from './page-data.server'

export const CreateAppPageEntry = async ({
  initialImage,
  uploadedApkId
}: { initialImage?: string; uploadedApkId?: string } = {}) => {
  const user = await getCurrentUserContext()
  if (!hasPermission(user.permissions, 'applications:create')) redirect('/apps')

  return (
    <OrchestratorPageBoundary
      load={() => getCreateAppPageData(user, uploadedApkId)}
      fallback={requestId => (
        <PlatformRouteUnavailable
          requestId={requestId}
          title={inventoryLabels.create}
          description='Configure a new managed Android device.'
          section={{ label: inventoryLabels.managed, href: '/apps' }}
        />
      )}
    >
      {({ images, initialSettings, initialUploadedApk, defaultImagePlayServices }) => (
        <EditorPage
          width='full'
          className='gap-2'
        >
          <CreateAppForm
            images={images}
            defaultImagePlayServices={defaultImagePlayServices}
            initialContainerImage={initialImage}
            initialSettings={initialSettings}
            permissions={user.permissions}
            canBuildImages={user.isPlatformAdmin}
            initialUploadedApk={initialUploadedApk}
            apkSelectionUnavailable={Boolean(uploadedApkId && !initialUploadedApk)}
          />
        </EditorPage>
      )}
    </OrchestratorPageBoundary>
  )
}
