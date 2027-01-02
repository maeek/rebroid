import { getTranslations } from 'next-intl/server'
import { PlatformRouteUnavailable } from '@/shared/ui/page/platform-route-unavailable'
import { ScheduledTasksPage } from '../../scheduled-tasks-page/scheduled-tasks-page'
import { loadPlatformSchedulerPageData } from './page-data.server'

export async function PlatformSchedulerPageEntry() {
  const result = await loadPlatformSchedulerPageData()

  if (!result.ok) {
    const t = await getTranslations('settingsScheduledTasks.page')
    return (
      <PlatformRouteUnavailable
        page='/admin/system/maintenance-tasks'
        requestId={result.requestId}
        description={t('description')}
      />
    )
  }

  return (
    <ScheduledTasksPage
      initialActions={result.data.actions}
      initialTasks={result.data.tasks}
      dockerHosts={result.data.dockerHosts}
    />
  )
}
