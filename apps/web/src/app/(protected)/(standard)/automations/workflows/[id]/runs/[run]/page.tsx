import { AutomationTracesPageEntry } from '@/features/automations/pages/automation-traces/page-entry'
import { pageMetadata } from '@/shared/navigation/page-metadata'

export const generateMetadata = pageMetadata('/automations/workflows/[id]/runs/[run]')

export default async function Page({ params }: { params: Promise<{ id: string; run: string }> }) {
  const { id, run } = await params
  return (
    <AutomationTracesPageEntry
      workflowId={id}
      runId={run}
    />
  )
}
