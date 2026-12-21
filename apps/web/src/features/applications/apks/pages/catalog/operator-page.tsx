import type { ReactNode } from 'react'
import { redirect } from 'next/navigation'
import { getTranslations } from 'next-intl/server'
import { orchestratorApkUploadsClient } from '@/server/orchestrator/applications/apk-client'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { loadFeatureFlags } from '@/server/orchestrator/features'
import { OrchestratorPageBoundary } from '@/server/orchestrator/orchestrator-page-boundary'
import { isFeatureEffective } from '@/shared/model/features/feature-availability'
import { canBrowseApks } from '@/shared/permissions/applications'
import { hasPermission } from '@/shared/permissions/permissions'
import { PlatformRouteUnavailable } from '@/shared/ui/page/platform-route-unavailable'
import { OperatorApksClient } from './operator-client'

export async function OperatorApksPage({ views }: { views?: ReactNode }) {
  const { ownerUserId, isPlatformAdmin, permissions } = await getCurrentUserContext()
  if (!canBrowseApks(permissions) && !isPlatformAdmin) redirect('/machines')
  const [t, flags] = await Promise.all([getTranslations('applications.apks.catalog'), loadFeatureFlags()])
  // The Registry stays open with Android off; only creating a device with an APK goes away.
  const canCreate = hasPermission(permissions, 'applications:create') && isFeatureEffective(flags, 'feature.android')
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
