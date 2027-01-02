'use client'

import { useTranslations } from 'next-intl'
import { useHostCount, useLocalHostName } from '@/shared/model/hosts/host-colors-context'
import { localDockerHostId } from '@/shared/model/platform/docker-host'
import { HostName } from '@/shared/ui/host-name'
import { machineRefOf } from './schedule-utils'
import { findSchedulerMachine, useSchedulerMachines } from './use-scheduler-machines'
import type { ScheduledTask, ScheduledTaskAction } from '@/shared/contracts/scheduled-task'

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
  runsOn
}: {
  task: ScheduledTask
  runsOn: ScheduledTaskAction['runsOn'] | undefined
}) => {
  const t = useTranslations('settingsScheduledTasks.place')
  if (runsOn === 'own') return <OwnMachine />
  if (runsOn === 'docker-hosts') return <span className='truncate'>{t('everyDocker')}</span>
  return runsOn === 'machine' ? <MachinePlace task={task} /> : null
}

/** The same as a sentence, for a dialog. The field for a machine names its agent already. */
export const ScheduledTaskPlaceNote = ({ runsOn }: { runsOn: ScheduledTaskAction['runsOn'] | undefined }) => {
  const t = useTranslations('settingsScheduledTasks.place')
  const tellsPlaces = useTellsPlaces()
  if (!tellsPlaces || (runsOn !== 'own' && runsOn !== 'docker-hosts')) return null
  return (
    <p className='text-sm text-foreground-muted'>
      {runsOn === 'own' ? t.rich('ownNote', { host: () => <OwnMachine /> }) : t('everyDockerNote')}
    </p>
  )
}
