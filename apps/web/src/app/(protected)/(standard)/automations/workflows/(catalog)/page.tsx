import { AutomationsListPageEntry } from '@/features/automations/pages/automations-list/page-entry'
import { requireFeature } from '@/server/orchestrator/features'
import { pageMetadata } from '@/shared/navigation/page-metadata'
import type { WorkflowGridSearchParams } from '@/shared/model/workflow-grid-query'

export const generateMetadata = pageMetadata('/automations/workflows')

export default async function AutomationsRoute({ searchParams }: { searchParams?: Promise<WorkflowGridSearchParams> }) {
  await requireFeature('feature.workflows')
  return <AutomationsListPageEntry searchParams={searchParams} />
}
