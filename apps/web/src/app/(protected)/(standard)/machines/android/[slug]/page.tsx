import { ApplicationViewerPageEntry } from '@/features/applications/pages/application-viewer/page-entry'
import { getApplicationPageMetadata } from '@/features/applications/pages/shared/application-page-data.server'
import { WorkflowStepToolsProvider } from '@/features/automations/step-trial/workflow-step-tools-provider'
import { ActivityEventsTable } from '@/features/settings/activity/activity-events-table'
import { AppActivityLoading } from '@/features/settings/activity/activity-page-skeleton'
import type { AuditSearchParams } from '@/shared/contracts/audit'

export const generateMetadata = async ({ params }: { params: Promise<{ slug: string }> }) =>
  getApplicationPageMetadata((await params).slug)

export default function Page(props: { params: Promise<{ slug: string }>; searchParams: Promise<AuditSearchParams> }) {
  return (
    <WorkflowStepToolsProvider>
      <ApplicationViewerPageEntry
        {...props}
        loadingActivity={<AppActivityLoading />}
        renderActivity={activity => <ActivityEventsTable {...activity} />}
      />
    </WorkflowStepToolsProvider>
  )
}
