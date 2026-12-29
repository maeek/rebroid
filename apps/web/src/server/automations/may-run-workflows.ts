import 'server-only'
import { loadFeatureFlags } from '@/server/orchestrator/features'
import { isFeatureEffective } from '@/shared/model/features/feature-availability'
import { hasPermission, type PermissionMap } from '@/shared/permissions/permissions'

/** Whether the account may run workflows and the feature is on, which decides the Workflows tab of a machine. */
export const mayRunWorkflows = async (permissions: PermissionMap) =>
  hasPermission(permissions, 'automations:run') && isFeatureEffective(await loadFeatureFlags(), 'feature.workflows')
