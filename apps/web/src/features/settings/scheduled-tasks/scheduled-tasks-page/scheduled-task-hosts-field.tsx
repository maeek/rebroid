'use client'

import { useTranslations } from 'next-intl'
import { FormField } from '@/components/ui/form-field'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { isLocalDockerHost } from '@/shared/model/platform/docker-host'
import { HostChecklist } from '@/shared/ui/host-checklist'
import type { TaskHosts } from './schedule-utils'
import type { HostChoice } from '@/shared/ui/host-field'

/** Chooses the agents that a Docker task works on. One that was chosen and is gone stays listed until it is left out. */
export const ScheduledTaskHostsField = ({
  hosts,
  value,
  modified,
  onChange
}: {
  hosts: readonly HostChoice[]
  value: TaskHosts
  modified: boolean
  onChange: (hosts: TaskHosts) => void
}) => {
  const t = useTranslations('settingsScheduledTasks.form.hosts')
  const tHosts = useTranslations('platform.hosts')
  const isAll = value === 'all'
  const chosen = new Set(isAll ? [] : value)
  const gone = [...chosen].filter(hostId => !hosts.some(host => host.id === hostId))
  const choices: HostChoice[] = [
    ...hosts,
    ...gone.map(hostId => ({ id: hostId, name: t(isLocalDockerHost(hostId) ? 'noEngine' : 'gone') }))
  ]

  return (
    <div className='grid gap-3'>
      <FormField
        layout='vertical'
        label={t('label')}
        description={isAll ? t('allDescription') : t('chosenDescription')}
        error={!isAll && chosen.size === 0 ? t('none') : undefined}
        modified={modified}
      >
        <SegmentedControl
          aria-label={t('label')}
          value={isAll ? 'all' : 'chosen'}
          options={[
            { value: 'all', label: t('all') },
            { value: 'chosen', label: t('chosen') }
          ]}
          onValueChange={next => onChange(next === 'all' ? 'all' : hosts.map(host => host.id))}
        />
      </FormField>
      {isAll ? null : (
        <HostChecklist
          label={t('chosen')}
          hosts={choices.map(({ id, name, connected }) => ({
            id,
            name,
            note: connected === false ? tHosts('away') : undefined
          }))}
          chosen={value}
          onChange={onChange}
        />
      )}
    </div>
  )
}
