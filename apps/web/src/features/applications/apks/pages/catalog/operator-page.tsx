import type { ReactNode } from 'react'
import { redirect } from 'next/navigation'
import { getTranslations } from 'next-intl/server'
import { orchestratorApkUploadsClient } from '@/server/orchestrator/applications/apk-client'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { OrchestratorPageBoundary } from '@/server/orchestrator/orchestrator-page-boundary'
import { canBrowseApks } from '@/shared/permissions/applications'
import { hasPermission } from '@/shared/permissions/permissions'
import { PlatformRouteUnavailable } from '@/shared/ui/page/platform-route-unavailable'
import { OperatorApksClient } from './operator-client'

export async function OperatorApksPage({ views }: { views?: ReactNode }) {
  const { ownerUserId, isPlatformAdmin, permissions } = await getCurrentUserContext()
  if (!canBrowseApks(permissions) && !isPlatformAdmin) redirect('/machines')
  const t = await getTranslations('applications.apks.catalog')
  const canCreate = hasPermission(permissions, 'applications:create')
  const canUpload = hasPermission(permissions, 'applications:upload-apk')
  return (
    <OrchestratorPageBoundary
      load={() => orchestratorApkUploadsClient.listChoices(ownerUserId)}
      fallback={requestId => (
        <PlatformRouteUnavailable
          title={t('title')}
          description={t('loadFailed')}
          requestId={requestId}
          backAction={{ label: t('backToDevices'), href: '/machines' }}
        />
      )}
    >
      {entries => (
        <OperatorApksClient
          entries={entries}
          canCreate={canCreate}
          canUpload={canUpload}
          canPublish={canUpload && isPlatformAdmin}
          views={views}
        />
      )}
    </OrchestratorPageBoundary>
  )
}
