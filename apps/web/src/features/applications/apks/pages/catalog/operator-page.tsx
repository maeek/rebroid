import { redirect } from 'next/navigation'
import { getTranslations } from 'next-intl/server'
import { loadAddableKinds } from '@/server/orchestrator/addable-kinds'
import { orchestratorApkUploadsClient } from '@/server/orchestrator/applications/apk-client'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { OrchestratorPageBoundary } from '@/server/orchestrator/orchestrator-page-boundary'
import { pagePath } from '@/shared/navigation/path'
import { canBrowseApks } from '@/shared/permissions/applications'
import { hasPermission } from '@/shared/permissions/permissions'
import { PlatformRouteUnavailable } from '@/shared/ui/page/platform-route-unavailable'
import { RegistryApksFrame } from '../registry/registry-apks-frame'
import { OperatorApksClient } from './operator-client'

export async function OperatorApksPage() {
  const user = await getCurrentUserContext()
  const { ownerUserId, isPlatformAdmin, permissions } = user
  if (!canBrowseApks(permissions) && !isPlatformAdmin) redirect(pagePath('/machines'))
  const [t, kinds] = await Promise.all([getTranslations('applications.apks.catalog'), loadAddableKinds(user)])
  // The Registry stays open with Android off; only creating a device with an APK goes away.
  const canCreate = kinds.includes('android')
  const canUpload = hasPermission(permissions, 'applications:upload-apk')
  return (
    <OrchestratorPageBoundary
      load={() => orchestratorApkUploadsClient.listChoices(ownerUserId)}
      fallback={requestId => (
        <PlatformRouteUnavailable
          page='/registry/apks'
          description={t('loadFailed')}
          requestId={requestId}
          backAction={{ label: t('backToDevices'), href: pagePath('/machines') }}
        />
      )}
    >
      {entries => (
        <RegistryApksFrame>
          <OperatorApksClient
            entries={entries}
            canCreate={canCreate}
            canUpload={canUpload}
            canPublish={canUpload && isPlatformAdmin}
          />
        </RegistryApksFrame>
      )}
    </OrchestratorPageBoundary>
  )
}
