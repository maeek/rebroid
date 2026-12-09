import { PlatformRouteUnavailable } from '@/shared/ui/page/platform-route-unavailable'
import { ScheduledTasksPage } from '../../scheduled-tasks-page/scheduled-tasks-page'
import { loadPlatformSchedulerPageData } from './page-data.server'

export async function PlatformSchedulerPageEntry() {
  const result = await loadPlatformSchedulerPageData()

  if (!result.ok) {
    return (
      <PlatformRouteUnavailable
        requestId={result.requestId}
        title='Maintenance tasks'
        description='Docker cleanup, data retention and integrity checks. Run any task now or on its schedule.'
        section={{ label: 'Administration' }}
      />
    )
  }

  return (
    <ScheduledTasksPage
      initialActions={result.data.actions}
      initialTasks={result.data.tasks}
    />
  )
}
