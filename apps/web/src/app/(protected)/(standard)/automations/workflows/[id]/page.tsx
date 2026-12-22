import { AutomationEditorPageEntry } from '@/features/automations/pages/automation-editor/page-entry'
import { requireFeature } from '@/server/orchestrator/features'
import { pageMetadata } from '@/shared/navigation/page-metadata'

export const generateMetadata = pageMetadata('/automations/workflows/[id]')

export default async function EditAutomationRoute({ params }: { params: Promise<{ id: string }> }) {
  await requireFeature('feature.workflows')
  return <AutomationEditorPageEntry params={params} />
}
