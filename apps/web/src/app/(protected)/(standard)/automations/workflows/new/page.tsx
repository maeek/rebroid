import { AutomationEditorPageEntry } from '@/features/automations/pages/automation-editor/page-entry'
import { NewWorkflowTypeEntry } from '@/features/automations/pages/automation-editor/type-entry'
import { isStarterId } from '@/features/automations/starters/workflow-starters'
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
  const { type: requested, starter } = await searchParams
  if (isStarterId(starter))
    return (
      <AutomationEditorPageEntry
        newType={null}
        starter={starter}
      />
    )
  if (requested === 'none') return <AutomationEditorPageEntry newType={null} />
  const types = await loadWorkflowTypes(await getCurrentUserContext())
  const type = newWorkflowType(types, typeof requested === 'string' ? requested : null)
  return type ? <AutomationEditorPageEntry newType={type} /> : <NewWorkflowTypeEntry types={types} />
}
