import { PlatformSchedulerPageEntry } from '@/features/settings/scheduled-tasks/pages/platform-scheduler/page-entry'
import { pageMetadata } from '@/shared/navigation/page-metadata'

export const generateMetadata = pageMetadata('/admin/system/maintenance-tasks')

export default function ScheduledTasksRoute() {
  return <PlatformSchedulerPageEntry />
}
