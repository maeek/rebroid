import { ApplicationActivityEntry } from '@/features/applications/pages/application-viewer/page-entry'
import { ActivityEventsTable } from '@/features/settings/activity/activity-events-table'
import { pageMetadata } from '@/shared/navigation/page-metadata'
import type { AuditSearchParams } from '@/shared/contracts/audit'

export const generateMetadata = pageMetadata('/machines/android/[slug]/activity')

export default function DeviceActivityPage(props: {
  params: Promise<{ slug: string }>
  searchParams: Promise<AuditSearchParams>
}) {
  return (
    <ApplicationActivityEntry
      {...props}
      renderActivity={activity => <ActivityEventsTable {...activity} />}
    />
  )
}
