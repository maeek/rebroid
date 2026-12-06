'use client'

import { useContext } from 'react'
import { getRuntimeTools } from '@/features/applications/viewer/tools/runtime-tools-panel/runtime-tool-definitions'
import {
  appResourceHref,
  appResourceLabels,
  type AppResourceView
} from '@/shared/model/applications/app-resource-links'
import { useFeatureFlags } from '@/shared/model/features/feature-flags-context'
import { hasPermission, type PermissionMap } from '@/shared/permissions/permissions'
import { ResourceNavigation } from '@/shared/ui/resource-navigation'
import { MobileDeviceViewerButton } from './mobile-device-action-slot'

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
  const viewerButton = useContext(MobileDeviceViewerButton)
  const { isFeatureEnabled } = useFeatureFlags()
  const canDiagnose =
    hasPermission(permissions, 'applications:view-backend-details') ||
    (!isForeignOwnedApp && hasPermission(permissions, 'applications:view-logs'))
  const visibleViews = new Set<AppResourceView>(['overview', 'configuration'])
  if (!isForeignOwnedApp) {
    for (const tool of getRuntimeTools({ permissions, isFeatureEnabled })) visibleViews.add(tool.id)
  }
  if (canViewAuditActivity) visibleViews.add('activity')
  if (canDiagnose) visibleViews.add('diagnostics')
  if (isFeatureEnabled('feature.firewall') && hasPermission(permissions, 'applications:configure-egress')) {
    visibleViews.add('network')
  }

  return (
    <ResourceNavigation
      label='App sections'
      leadingAction={viewerButton}
      preserveScroll
      items={appTabs
        .filter(view => visibleViews.has(view))
        .map(view => ({
          id: view,
          label: appResourceLabels[view],
          href: loading ? undefined : appResourceHref(appId, view),
          current: active === view || (view === 'configuration' && active === 'profiles')
        }))}
    />
  )
}
