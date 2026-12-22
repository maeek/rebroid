import { AutomationEditorPageEntry } from '@/features/automations/pages/automation-editor/page-entry'
import { requireFeature } from '@/server/orchestrator/features'
import { pageMetadata } from '@/shared/navigation/page-metadata'

export const generateMetadata = pageMetadata('/automations/workflows/new')

export default async function CreateAutomationRoute() {
  await requireFeature('feature.workflows')
  return <AutomationEditorPageEntry />
}
