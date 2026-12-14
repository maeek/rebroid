import { redirect } from 'next/navigation'
import { orchestratorApkUploadsClient } from '@/server/orchestrator/applications/apk-client'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { OrchestratorPageBoundary } from '@/server/orchestrator/orchestrator-page-boundary'
import { canBrowseApks } from '@/shared/permissions/applications'
import { hasPermission } from '@/shared/permissions/permissions'
import { PlatformRouteUnavailable } from '@/shared/ui/page/platform-route-unavailable'
import { OperatorApksClient } from './operator-client'

export async function OperatorApksPage() {
  const { ownerUserId, isPlatformAdmin, permissions } = await getCurrentUserContext()
  if (!canBrowseApks(permissions)) redirect('/devices')
  const canCreate = hasPermission(permissions, 'applications:create')
  const canUpload = hasPermission(permissions, 'applications:upload-apk')
  return (
    <OrchestratorPageBoundary
      load={() => orchestratorApkUploadsClient.listChoices(ownerUserId)}
      fallback={requestId => (
        <PlatformRouteUnavailable
          title='APK library'
          description='Could not load your available APKs.'
          requestId={requestId}
          backAction={{ label: 'Go to devices', href: '/devices' }}
        />
      )}
    >
      {entries => (
        <OperatorApksClient
          entries={entries}
          canCreate={canCreate}
          canUpload={canUpload}
          canPublish={canUpload && isPlatformAdmin}
        />
      )}
    </OrchestratorPageBoundary>
  )
}
