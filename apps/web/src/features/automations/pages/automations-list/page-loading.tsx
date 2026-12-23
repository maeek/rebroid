import { loadWorkflowTypes } from '@/server/orchestrator/automations/workflow-types'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { AutomationsListPageSkeleton } from '../../automations-page/automation-page-skeletons'

export async function AutomationsListPageLoading() {
  const user = await getCurrentUserContext()
  return (
    <AutomationsListPageSkeleton
      machineTypes={await loadWorkflowTypes(user.permissions)}
      canManageHistoryRetention={user.isPlatformAdmin}
    />
  )
}
