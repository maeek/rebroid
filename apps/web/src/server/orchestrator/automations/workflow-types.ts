import 'server-only'
import { isFeatureEffective } from '@/shared/model/features/feature-availability'
import { availableTypes } from '@/shared/model/workflows/workflow-machine'
import { loadFeatureFlags } from '../features'
import type { PermissionMap } from '@/shared/permissions/permissions'

export const loadWorkflowTypes = async (permissions: PermissionMap) => {
  const flags = await loadFeatureFlags()
  return availableTypes(permissions, feature => isFeatureEffective(flags, feature))
}
