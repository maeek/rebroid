import { isActiveBackupJob } from '@/shared/model/backups/backup-presentation'
import type { AutomationAiProvider } from '@/shared/contracts/ai-provider'
import type { BackupsOverview } from '@/shared/contracts/backups'
import type { ScheduledTask } from '@/shared/contracts/scheduled-task'
import type { HostReadStatus, VirtualMachineList } from '@/shared/contracts/virtual-machines'

/** What the glances of the section pages say, taken from what the pages themselves read. */

const newestOf = <T>(items: readonly T[], at: (item: T) => string) =>
  items.reduce<T | undefined>(
    (newest, item) => (newest && Date.parse(at(newest)) >= Date.parse(at(item)) ? newest : item),
    undefined
  )

/** How many tasks failed on their last run, and which one runs next. */
export const maintenanceAtAGlance = (tasks: readonly ScheduledTask[]) => {
  const planned = tasks
    .flatMap(({ enabled, predefinedKey, name, nextRunAt }) =>
      enabled && nextRunAt ? [{ key: predefinedKey, name, at: nextRunAt }] : []
    )
    .toSorted((left, right) => Date.parse(left.at) - Date.parse(right.at))
  return { failed: tasks.filter(task => task.lastStatus === 'failed').length, next: planned[0] ?? null }
}

export const backupsAtAGlance = ({ files, jobs }: Pick<BackupsOverview, 'files' | 'jobs'>) => {
  const lastJob = newestOf(jobs, job => job.createdAt)
  let state: 'running' | 'failed' | 'idle' = 'idle'
  if (jobs.some(isActiveBackupJob)) state = 'running'
  else if (lastJob?.status === 'failed') state = 'failed'
  return { state, lastAt: newestOf(files, file => file.modifiedAt)?.modifiedAt ?? null }
}

/** The disk or pool with the smallest share of free space. One without a size says nothing. */
export const fullest = <T extends { freeBytes: number; totalBytes: number }>(places: readonly T[]) =>
  places
    .filter(({ totalBytes }) => totalBytes > 0)
    .toSorted((left, right) => left.freeBytes / left.totalBytes - right.freeBytes / right.totalBytes)[0]

/** The model that steers workflows, else one that is a default for something, of the models that can be used now. */
export const mainModel = (providers: readonly AutomationAiProvider[]) => {
  const on = providers.filter(provider => provider.enabled)
  const models = on.flatMap(provider =>
    provider.models
      .filter(model => model.enabled)
      .map(model => ({ model: model.label, provider: provider.label, defaultFor: model.defaultFor }))
  )
  const main =
    models.find(({ defaultFor }) => defaultFor.includes('controller')) ??
    models.find(({ defaultFor }) => defaultFor.length > 0)
  return { models: models.length, main, billingIssue: on.some(provider => provider.billingIssue) }
}

const awayStates: ReadonlySet<HostReadStatus['state']> = new Set(['unreachable', 'unsupported', 'host-key-changed'])

const isAway = (host: HostReadStatus) => awayStates.has(host.state)

/** What the agents answered, with null for a read that failed. An agent that is away still has its last known list. */
export const inventoryAtAGlance = <List extends { host: HostReadStatus }>(reads: readonly (List | null)[]) => ({
  lists: reads.filter(list => list !== null),
  away: reads.filter(list => list === null || isAway(list.host)).length
})

export const machinesAtAGlance = ({ hosts, machines }: VirtualMachineList) => ({
  total: machines.length,
  running: machines.filter(({ state }) => state === 'running').length,
  attention: machines.filter(({ state, restartNeeded, warning }) => state === 'crashed' || restartNeeded || warning)
    .length,
  away: hosts.filter(isAway).length
})
