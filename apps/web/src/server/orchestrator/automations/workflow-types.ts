import 'server-only'
import { isFeatureEffective } from '@/shared/model/features/feature-availability'
import { availableTypes } from '@/shared/model/workflows/workflow-machine'
import { loadFeatureFlags } from '../features'
import type { WorkflowAccount } from '@/shared/permissions/workflows'

export const loadWorkflowTypes = async (account: WorkflowAccount) => {
  const flags = await loadFeatureFlags()
  return availableTypes(account, feature => isFeatureEffective(flags, feature))
}
