import { runSafeAction } from '@/server/actions/safe-action'
import { requireAdmin } from '@/server/auth/authorization'
import { readWhileOn } from '@/server/orchestrator/features'
import { readDockerHostChoices } from '@/server/orchestrator/platform/docker-hosts'
import { orchestratorScheduledTasksClient } from '@/server/orchestrator/scheduled-tasks/client'

export const loadPlatformSchedulerPageData = async () => {
  await requireAdmin()
  return runSafeAction(
    async () => {
      const [actions, tasks, dockerHosts] = await Promise.all([
        orchestratorScheduledTasksClient.listActions(),
        orchestratorScheduledTasksClient.list(),
        readWhileOn('feature.docker', readDockerHostChoices, [])
      ])
      return { actions, tasks, dockerHosts }
    },
    { fallbackMessage: 'Could not load maintenance tasks.', logLabel: 'Load maintenance tasks' }
  )
}
