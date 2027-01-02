import type { SaveScheduledTaskInput, ScheduledTask, ScheduledTaskAction } from '@/shared/contracts/scheduled-task'
import type { ScheduleDraft } from '@/shared/model/automation-schedule'
import type { HostChoice } from '@/shared/ui/host-field'

export type FormState = Omit<SaveScheduledTaskInput, 'cronExpression'> & {
  id?: string
  kind?: ScheduledTask['kind']
  predefinedKey?: string | null
  schedule: ScheduleDraft
}

export type ScheduledTasksPageProps = {
  initialActions: ScheduledTaskAction[]
  initialTasks: ScheduledTask[]
  /** The agents with Docker, which the Docker tasks can work on. */
  dockerHosts?: readonly HostChoice[]
}
