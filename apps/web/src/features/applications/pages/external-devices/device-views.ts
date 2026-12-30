import { hasPermission, type PermissionMap } from '@/shared/permissions/permissions'
import { canRunAiAgent } from '@/shared/permissions/workflows'
import type { FeatureFlagKey } from '@/shared/contracts/feature-flags'
import type { ExternalDeviceView } from '@/shared/model/applications/external-device-links'

/** The sections an account may open. Most need the device itself, which only its owner may use. */
export const externalDeviceViewsFor = ({
  permissions,
  isAdmin,
  owned,
  enabled
}: {
  permissions: PermissionMap
  isAdmin: boolean
  owned: boolean
  enabled: (key: FeatureFlagKey) => boolean
}) => {
  const canUse = owned && hasPermission(permissions, 'devices:use-external')
  const views: ExternalDeviceView[] = ['overview', 'connection']
  if (isAdmin) views.push('activity')
  if (canUse && hasPermission(permissions, 'applications:view-logs')) views.push('diagnostics')
  if (canUse && hasPermission(permissions, 'automations:run') && enabled('feature.workflows')) views.push('workflows')
  if (canUse && canRunAiAgent(permissions, enabled) && hasPermission(permissions, 'applications:capture-screenshot'))
    views.push('ai-agent')
  return views
}
