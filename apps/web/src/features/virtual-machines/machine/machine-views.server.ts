import { loadFeatureFlags } from '@/server/orchestrator/features'
import { isFeatureEffective } from '@/shared/model/features/feature-availability'
import { hasPermission, type PermissionMap } from '@/shared/permissions/permissions'

export const mayRunWorkflows = async (permissions: PermissionMap) =>
  hasPermission(permissions, 'automations:run') && isFeatureEffective(await loadFeatureFlags(), 'feature.workflows')
