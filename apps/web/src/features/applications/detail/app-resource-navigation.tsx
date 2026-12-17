'use client'

import { useContext } from 'react'
import { useTranslations } from 'next-intl'
import { getRuntimeTools } from '@/features/applications/viewer/tools/runtime-tools-panel/runtime-tool-definitions'
import { appResourceHref, type AppResourceView } from '@/shared/model/applications/app-resource-links'
import { useFeatureFlags } from '@/shared/model/features/feature-flags-context'
import { resolveAppDiagnosticsAccess } from '@/shared/permissions/applications'
import { canConfigureEgress } from '@/shared/permissions/network'
import { MobileDeviceViewerButton } from '@/shared/ui/device-page/mobile-device-action-slot'
import { ResourceNavigation } from '@/shared/ui/resource-navigation'
import { useAiAgentAvailable } from './ai-agent-availability'
import type { PermissionMap } from '@/shared/permissions/permissions'

const appTabs = [
  'overview',
  'ai-agent',
  'workflows',
  'files',
  'activity',
  'diagnostics',
  'configuration',
  'network'
] as const

export const AppResourceNavigation = ({
  appId,
  active,
  permissions,
  isForeignOwnedApp,
  canViewAuditActivity = false,
  loading = false
}: {
  loading?: boolean
  appId: string
  active: AppResourceView | undefined
  permissions: PermissionMap
  isForeignOwnedApp: boolean
  canViewAuditActivity?: boolean
}) => {
  const t = useTranslations('applications.detail')
  const viewerButton = useContext(MobileDeviceViewerButton)
  const { isFeatureEnabled } = useFeatureFlags()
  const aiAgentAvailable = useAiAgentAvailable()
  const { canDiagnose } = resolveAppDiagnosticsAccess(permissions, isForeignOwnedApp)
  const visibleViews = new Set<AppResourceView>(['overview', 'configuration'])
  if (!isForeignOwnedApp) {
    for (const tool of getRuntimeTools({ aiAgentAvailable, permissions, isFeatureEnabled })) visibleViews.add(tool.id)
  }
  if (canViewAuditActivity) visibleViews.add('activity')
  if (canDiagnose) visibleViews.add('diagnostics')
  if (canConfigureEgress(permissions, isFeatureEnabled)) visibleViews.add('network')

  return (
    <ResourceNavigation
      label={t('navigation.label')}
      leadingAction={viewerButton}
      preserveScroll
      items={appTabs
        .filter(view => visibleViews.has(view))
        .map(view => ({
          id: view,
          label: t(`views.${view}`),
          href: loading ? undefined : appResourceHref(appId, view),
          current: active === view || (view === 'configuration' && active === 'profiles')
        }))}
    />
  )
}
