import { AutomationTriggersPageEntry } from '@/features/automations/pages/automation-triggers/page-entry'
import { requireFeature } from '@/server/orchestrator/features'
import { pageMetadata } from '@/shared/navigation/page-metadata'
import type { WorkflowGridSearchParams } from '@/shared/model/workflow-grid-query'

export const generateMetadata = pageMetadata('/automations/schedules')

export default async function AutomationTriggersRoute({
  searchParams
}: {
  searchParams?: Promise<WorkflowGridSearchParams>
}) {
  await requireFeature('feature.workflows')
  return <AutomationTriggersPageEntry searchParams={searchParams} />
}
