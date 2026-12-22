import { ActiveWorkflowRunsPageEntry } from '@/features/automations/pages/active-workflow-runs/page-entry'
import { pageMetadata } from '@/shared/navigation/page-metadata'

export const generateMetadata = pageMetadata('/automations/runs/active')

export default function ActiveWorkflowRunsRoute() {
  return <ActiveWorkflowRunsPageEntry />
}
