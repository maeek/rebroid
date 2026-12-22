import { AutomationTracesPageEntry } from '@/features/automations/pages/automation-traces/page-entry'
import { pageMetadata } from '@/shared/navigation/page-metadata'
import type { WorkflowGridSearchParams } from '@/shared/model/workflow-grid-query'

export const generateMetadata = pageMetadata('/automations/workflows/[id]/runs')

export default async function Page({
  params,
  searchParams
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<WorkflowGridSearchParams>
}) {
  return (
    <AutomationTracesPageEntry
      workflowId={(await params).id}
      searchParams={await searchParams}
    />
  )
}
