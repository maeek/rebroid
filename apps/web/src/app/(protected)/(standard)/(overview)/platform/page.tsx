import { PlatformOverviewPageEntry } from '@/features/platform/pages/platform-overview/page-entry'
import { WorkflowShortcuts } from '@/features/shortcuts/workflow-shortcuts'

export default function OverviewPage() {
  return <PlatformOverviewPageEntry shortcuts={<WorkflowShortcuts scope='all' />} />
}
