'use client'

import { useFormatter, useTranslations } from 'next-intl'
import { useHostCount, useLocalHostName } from '@/shared/model/hosts/host-colors-context'
import { localDockerHostId } from '@/shared/model/platform/docker-host'
import { HostName } from '@/shared/ui/host-name'
import { machineRefOf, taskHostsOf } from './schedule-utils'
import { findSchedulerMachine, useSchedulerMachines } from './use-scheduler-machines'
import type { ScheduledTask, ScheduledTaskAction } from '@/shared/contracts/scheduled-task'
import type { HostChoice } from '@/shared/ui/host-field'

type PlaceOfAction = Pick<ScheduledTaskAction, 'runsOn' | 'defaultHosts'>

/** Whether it has to be said where a task runs. With Rebroid's own machine alone there is only one answer. */
export const useTellsPlaces = () => useHostCount() > 1

const OwnMachine = () => {
  const t = useTranslations('platform.hosts')
  return (
    <HostName
      hostId={localDockerHostId}
      name={useLocalHostName() ?? t('local')}
    />
  )
}

/** Whether a task is left on Rebroid's own server, which has no Docker. Without a list of agents that is not known. */
const hasNoEngine = (hosts: readonly HostChoice[], chosen: readonly string[]) =>
  hosts.length > 0 &&
  chosen.length === 1 &&
  chosen[0] === localDockerHostId &&
  !hosts.some(({ id }) => id === chosen[0])

/** The chosen agents that are still there, with their names. */
const listedOf = (hosts: readonly HostChoice[], chosen: readonly string[]) =>
  hosts.filter(({ id }) => chosen.includes(id))

/** The agents that a Docker task works on. */
const DockerPlace = ({
  task,
  action,
  hosts
}: {
  task: ScheduledTask
  action: PlaceOfAction
  hosts: readonly HostChoice[]
}) => {
  const t = useTranslations('settingsScheduledTasks.place')
  const chosen = taskHostsOf(task.payload, action)
  if (chosen === 'all') return <span className='truncate'>{t('all')}</span>
  const listed = listedOf(hosts, chosen)
  if (hasNoEngine(hosts, chosen)) return <span className='truncate text-foreground-muted'>{t('noEngine')}</span>
  if (listed.length === 0) {
    // Without a list of agents, Rebroid's own machine is still known.
    if (chosen.includes(localDockerHostId)) return <OwnMachine />
    return <span className='truncate text-danger'>{t('gone')}</span>
  }
  if (listed.length === 1)
    return (
      <HostName
        hostId={listed[0].id}
        name={listed[0].name}
      />
    )
  return (
    <span
      className='truncate'
      title={listed.map(({ name }) => name).join(', ')}
    >
      {t('several', { count: listed.length })}
    </span>
  )
}

/** The agent of the machine that a power task acts on. */
const MachinePlace = ({ task }: { task: ScheduledTask }) => {
  const ref = machineRefOf(task.payload)
  const machines = useSchedulerMachines(Boolean(ref))
  const host = ref && machines.data ? findSchedulerMachine(machines.data, ref).host : undefined
  if (!host) return null
  return (
    <HostName
      hostId={host.hostId}
      name={host.name}
    />
  )
}

/** Where a task runs, for the list. Nothing for an action that this release no longer knows. */
export const ScheduledTaskPlace = ({
  task,
  action,
  hosts
}: {
  task: ScheduledTask
  action: PlaceOfAction | undefined
  hosts: readonly HostChoice[]
}) => {
  if (action?.runsOn === 'own') return <OwnMachine />
  if (action?.runsOn === 'docker-hosts')
    return (
      <DockerPlace
        task={task}
        action={action}
        hosts={hosts}
      />
    )
  return action?.runsOn === 'machine' ? <MachinePlace task={task} /> : null
}

/** The same as a sentence, for a dialog. The field for a machine names its agent already. */
export const ScheduledTaskPlaceNote = ({
  action,
  payload,
  hosts
}: {
  action: PlaceOfAction | undefined
  payload: ScheduledTask['payload'] | undefined
  hosts: readonly HostChoice[]
}) => {
  const t = useTranslations('settingsScheduledTasks.place')
  const format = useFormatter()
  const tellsPlaces = useTellsPlaces()
  if (!tellsPlaces || (action?.runsOn !== 'own' && action?.runsOn !== 'docker-hosts')) return null
  const chosen = action.runsOn === 'own' ? [localDockerHostId] : taskHostsOf(payload, action)
  const listed = chosen === 'all' ? [] : listedOf(hosts, chosen)
  const isOwnOnly = chosen !== 'all' && chosen.length === 1 && chosen[0] === localDockerHostId
  const text = () => {
    if (action.runsOn === 'docker-hosts' && chosen !== 'all' && hasNoEngine(hosts, chosen)) return t('noEngineNote')
    if (isOwnOnly) return t.rich('ownNote', { host: () => <OwnMachine /> })
    if (chosen === 'all') return t('allNote')
    if (listed.length === 0) return t('goneNote')
    return t.rich('chosenNote', {
      hosts: () =>
        format.list(
          listed.map(({ id, name }) => (
            <HostName
              key={id}
              hostId={id}
              name={name}
            />
          ))
        )
    })
  }
  return <p className='text-sm text-foreground-muted'>{text()}</p>
}
