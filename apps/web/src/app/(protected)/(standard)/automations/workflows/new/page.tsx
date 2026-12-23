import { AutomationEditorPageEntry } from '@/features/automations/pages/automation-editor/page-entry'
import { NewWorkflowTypeEntry } from '@/features/automations/pages/automation-editor/type-entry'
import { loadWorkflowTypes } from '@/server/orchestrator/automations/workflow-types'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { requireFeature } from '@/server/orchestrator/features'
import { newWorkflowType } from '@/shared/model/workflows/workflow-machine'
import { pageMetadata } from '@/shared/navigation/page-metadata'

export const generateMetadata = pageMetadata('/automations/workflows/new')

export default async function CreateAutomationRoute({
  searchParams
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  await requireFeature('feature.workflows')
  const { permissions } = await getCurrentUserContext()
  const types = await loadWorkflowTypes(permissions)
  const requested = (await searchParams).type
  const type = newWorkflowType(types, typeof requested === 'string' ? requested : null)
  return type ? <AutomationEditorPageEntry newType={type} /> : <NewWorkflowTypeEntry types={types} />
}
