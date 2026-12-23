import { loadWorkflowTypes } from '@/server/orchestrator/automations/workflow-types'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { AutomationCreatePageSkeleton } from '../../automations-page/automation-page-skeletons'

export async function AutomationCreatePageLoading() {
  return <AutomationCreatePageSkeleton types={await loadWorkflowTypes(await getCurrentUserContext())} />
}
