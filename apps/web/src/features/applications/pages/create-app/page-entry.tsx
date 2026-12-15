import { redirect } from 'next/navigation'
import { getTranslations } from 'next-intl/server'
import { CreateAppForm } from '@/features/applications/create/create-app-form'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { OrchestratorPageBoundary } from '@/server/orchestrator/orchestrator-page-boundary'
import { hasPermission } from '@/shared/permissions/permissions'
import { EditorPage } from '@/shared/ui/page/editor-page'
import { PlatformRouteUnavailable } from '@/shared/ui/page/platform-route-unavailable'
import { getCreateAppPageData } from './page-data.server'

const CreateAppUnavailable = async ({ requestId }: { requestId?: string }) => {
  const t = await getTranslations('applications')
  return (
    <PlatformRouteUnavailable
      requestId={requestId}
      title={t('create.form.title')}
      description={t('createAppPage.description')}
      section={{ label: t('create.form.devicesSection'), href: '/devices' }}
    />
  )
}

export const CreateAppPageEntry = async ({
  initialImage,
  uploadedApkId,
  importKey
}: { initialImage?: string; uploadedApkId?: string; importKey?: string } = {}) => {
  const user = await getCurrentUserContext()
  if (!hasPermission(user.permissions, 'applications:create')) redirect('/devices')

  return (
    <OrchestratorPageBoundary
      load={() => getCreateAppPageData(user, uploadedApkId)}
      fallback={requestId => <CreateAppUnavailable requestId={requestId} />}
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
            canManageGateways={user.isPlatformAdmin}
            initialUploadedApk={initialUploadedApk}
            apkSelectionUnavailable={Boolean(uploadedApkId && !initialUploadedApk)}
            importKey={importKey}
          />
        </EditorPage>
      )}
    </OrchestratorPageBoundary>
  )
}
