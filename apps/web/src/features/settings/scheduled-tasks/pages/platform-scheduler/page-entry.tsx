import { getTranslations } from 'next-intl/server'
import { PlatformRouteUnavailable } from '@/shared/ui/page/platform-route-unavailable'
import { ScheduledTasksPage } from '../../scheduled-tasks-page/scheduled-tasks-page'
import { loadPlatformSchedulerPageData } from './page-data.server'

export async function PlatformSchedulerPageEntry() {
  const result = await loadPlatformSchedulerPageData()

  if (!result.ok) {
    const [t, tShell] = await Promise.all([
      getTranslations('settingsScheduledTasks.page'),
      getTranslations('shell.navigation.sections')
    ])
    return (
      <PlatformRouteUnavailable
        requestId={result.requestId}
        title={t('title')}
        description={t('description')}
        section={{ label: tShell('administration') }}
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
