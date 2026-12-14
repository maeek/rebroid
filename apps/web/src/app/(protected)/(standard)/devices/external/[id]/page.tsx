import { ExternalDeviceDetail } from '@/features/applications/pages/external-devices/device-detail'
import { WorkflowStepToolsProvider } from '@/features/automations/step-trial/workflow-step-tools-provider'
import { ActivityEventsTable } from '@/features/settings/activity/activity-events-table'
import type { AuditSearchParams } from '@/shared/contracts/audit'

export default async function Page({
  params,
  searchParams
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<AuditSearchParams>
}) {
  const [{ id }, search] = await Promise.all([params, searchParams])
  return (
    <WorkflowStepToolsProvider>
      <ExternalDeviceDetail
        id={id}
        search={search}
        renderActivity={activity => <ActivityEventsTable {...activity} />}
      />
    </WorkflowStepToolsProvider>
  )
}
